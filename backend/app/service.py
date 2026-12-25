import hashlib
import json
from collections.abc import Callable
from datetime import date
from math import sqrt
from typing import NamedTuple

from fastapi import HTTPException
from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from .ai import CareNoteExtractor, CareNoteProviderError, EmbeddingClient, PlantHealthAssessor, PlantKnowledgeAnswerer, complete_known_care_note_fields, drop_unsupported_garden_scope, settle_care_note_date
from .knowledge import SEED_KNOWLEDGE_CARDS
from .models import CareEvent, CareTask, Garden, GrowingArea, HealthRecord, KnowledgeChunk, KnowledgeSource, PlannedPlanting, Planting, SeasonPlan, Workspace, WorkspaceCareEvent, WorkspaceCareTask
from .rotation import ROTATION_GROWING_AREA_KINDS, RotationPlanting, evaluate_rotation
from .schemas import CareNoteDraftRequest, CareNoteExtraction, PlantHealthAssessmentRequest, PlantKnowledgeAnswer, PlantKnowledgeQuestion, RotationGuidanceRequest, WorkspaceImport, WorkspaceSave


def import_fingerprint(workspace: WorkspaceImport) -> str:
    payload = workspace.model_dump(mode="json", by_alias=True, exclude_none=True)
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def load_workspace(session: Session, workspace_id: str) -> Workspace | None:
    query = (
        select(Workspace)
        .where(Workspace.id == workspace_id)
        .execution_options(populate_existing=True)
        .options(
            selectinload(Workspace.gardens).selectinload(Garden.growing_areas),
            selectinload(Workspace.gardens).selectinload(Garden.plantings).joinedload(Planting.growing_area),
            selectinload(Workspace.gardens).selectinload(Garden.season_plans).selectinload(SeasonPlan.plantings).joinedload(PlannedPlanting.growing_area),
            selectinload(Workspace.gardens).selectinload(Garden.care_events),
            selectinload(Workspace.gardens).selectinload(Garden.care_tasks),
            selectinload(Workspace.gardens).selectinload(Garden.health_records),
            selectinload(Workspace.care_events),
            selectinload(Workspace.care_tasks),
        )
    )
    revision_query = select(Workspace.revision).where(Workspace.id == workspace_id)
    # Relationship queries can straddle a concurrent commit under READ COMMITTED.
    for _ in range(3):
        workspace = session.scalar(query)
        if workspace is None or workspace.revision == session.scalar(revision_query):
            return workspace
    raise HTTPException(status_code=503, detail="The workspace is being updated. Try again.")


def import_workspace(session: Session, payload: WorkspaceImport, owner_id: str | None = None) -> Workspace:
    fingerprint = import_fingerprint(payload)
    existing = load_workspace(session, payload.workspace_id)
    if existing:
        if existing.import_hash == fingerprint:
            return existing
        raise HTTPException(
            status_code=409,
            detail="This workspace was already imported. Use the server-backed workflow for later changes.",
        )

    workspace = Workspace(
        id=payload.workspace_id,
        schema_version=payload.version,
        selected_garden_external_id=payload.selected_garden_id,
        import_hash=fingerprint,
        owner_id=owner_id,
    )
    session.add(workspace)
    try:
        write_workspace(workspace, payload)
        session.commit()
    except IntegrityError as error:
        session.rollback()
        if owner_id is None or load_account_workspace(session, owner_id) is None:
            raise
        raise account_has_workspace() from error
    return load_workspace(session, payload.workspace_id)  # type: ignore[return-value]


def account_has_workspace() -> HTTPException:
    return HTTPException(status_code=409, detail="This account already has saved gardens.")


def load_account_workspace(session: Session, account_id: str) -> Workspace | None:
    workspace_id = session.scalar(select(Workspace.id).where(Workspace.owner_id == account_id))
    return load_workspace(session, workspace_id) if workspace_id is not None else None


def claim_workspace(session: Session, workspace_id: str, account_id: str) -> Workspace:
    """Give a trial workspace to an account (ADR-0091). Repeating the claim changes nothing.

    One conditional UPDATE decides the owner, so two accounts cannot both win.
    """
    try:
        claimed = session.execute(
            update(Workspace)
            .where(Workspace.id == workspace_id, or_(Workspace.owner_id.is_(None), Workspace.owner_id == account_id))
            .values(owner_id=account_id)
        )
        session.commit()
    except IntegrityError as error:
        session.rollback()
        raise account_has_workspace() from error
    if claimed.rowcount != 1:
        raise HTTPException(status_code=404, detail="Workspace not found")
    return load_workspace(session, workspace_id)  # type: ignore[return-value]


def delete_account(session: Session, account_id: str, delete_user: Callable[[str], None]) -> None:
    """Delete the account's gardens and its sign-in together (ADR-0091).

    The gardens are deleted first but committed last: if the sign-in cannot be
    deleted, nothing is. If the commit fails instead, the request can be
    repeated, because a missing sign-in counts as deleted.
    """
    workspace = load_account_workspace(session, account_id)
    if workspace is not None:
        session.delete(workspace)
        session.flush()
    delete_user(account_id)
    session.commit()


def update_workspace(session: Session, payload: WorkspaceSave) -> dict:
    # Optimistic lock: bump the revision only if it still matches what the
    # client read. The conditional UPDATE is atomic, so two clients racing on
    # the same revision cannot both win.
    claimed = session.execute(
        update(Workspace)
        .where(Workspace.id == payload.workspace_id, Workspace.revision == payload.revision)
        .values(revision=Workspace.revision + 1)
    )
    if claimed.rowcount != 1:
        session.rollback()
        current_revision = session.scalar(select(Workspace.revision).where(Workspace.id == payload.workspace_id))
        if current_revision is None:
            raise HTTPException(status_code=404, detail="Workspace not found")
        raise HTTPException(
            status_code=409,
            detail={
                "message": "This workspace was changed elsewhere since it was loaded. Reload it before saving again.",
                "currentRevision": current_revision,
            },
        )
    workspace = load_workspace(session, payload.workspace_id)
    assert workspace is not None
    write_workspace(workspace, payload)
    session.flush()
    saved = load_workspace(session, payload.workspace_id)
    assert saved is not None
    response = workspace_response(saved)
    session.commit()
    return response


def rotation_guidance(
    session: Session,
    workspace_id: str,
    garden_id: str,
    payload: RotationGuidanceRequest,
) -> dict:
    workspace = load_workspace(session, workspace_id)
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    garden = next((garden for garden in workspace.gardens if garden.external_id == garden_id), None)
    if garden is None:
        raise HTTPException(status_code=404, detail="Garden not found in this workspace")
    area = next((area for area in garden.growing_areas if area.external_id == payload.growing_area_id), None)
    if area is None:
        raise HTTPException(status_code=422, detail="growingAreaId must reference a growing area in this garden")
    if payload.exclude_planting_id:
        excluded = next((planting for planting in garden.plantings if planting.external_id == payload.exclude_planting_id), None)
        if excluded is None or excluded.growing_area_id != area.id:
            raise HTTPException(status_code=422, detail="excludePlantingId must reference a planting in this growing area")
    evaluation = evaluate_rotation(
        growing_area_kind=area.kind,
        crop_family=payload.crop_family,
        planting_date=payload.planting_date,
        plantings=[
            RotationPlanting(
                id=planting.external_id,
                common_name=planting.common_name,
                crop_family=planting.crop_family,
                planting_date=planting.planting_date,
            )
            for planting in garden.plantings
            if planting.growing_area_id == area.id and planting.external_id != payload.exclude_planting_id
        ],
    )
    history = [
        {
            "plantingId": planting.id,
            "commonName": planting.common_name,
            "cropFamily": planting.crop_family,
            "plantingDate": planting.planting_date,
            "season": planting.planting_date.year,
        }
        for planting in evaluation["history"]
    ]
    warning_plantings = [
        {
            "plantingId": planting.id,
            "commonName": planting.common_name,
            "cropFamily": planting.crop_family,
            "plantingDate": planting.planting_date,
            "season": planting.planting_date.year,
        }
        for planting in evaluation["warning_plantings"]
    ]
    return {
        "growingAreaId": area.external_id,
        "growingAreaKind": area.kind,
        "season": payload.planting_date.year,
        "history": history,
        "warning": {"cropFamily": payload.crop_family, "plantings": warning_plantings} if evaluation["warning"] else None,
        "automatedWarningSupported": area.kind in ROTATION_GROWING_AREA_KINDS,
        "hasAutomaticCompatibilityConclusion": evaluation["has_automatic_compatibility_conclusion"],
        "rotationFriendlyCropFamilies": evaluation["rotation_friendly_crop_families"],
    }


NOT_COMPLETED_MESSAGES = {
    "planned": "This note describes care that has not happened yet. Write a completed action, or fill in the record manually.",
    "negated": "This note says the care did not happen, so there is nothing to record.",
    "multiple": "This note describes more than one care action. Write one action per note, or fill in the record manually.",
    "unrelated": "This note does not describe a watering or fertilizing action. Plant health questions belong in Plant Health.",
}


class CareNoteArea(NamedTuple):
    id: str
    name: str


class CareNotePlanting(NamedTuple):
    id: str
    common_name: str
    growing_area_id: str | None


class CareNoteGarden(NamedTuple):
    """What a care note needs from a garden: names for the model, IDs for the draft.

    Built from a stored garden locally, and from the fixed demo garden in the
    public demo (ADR-0059), so both paths share the same draft rules.
    """

    name: str
    areas: tuple[CareNoteArea, ...]
    plantings: tuple[CareNotePlanting, ...]

    def model_context(self) -> dict[str, object]:
        return {
            "name": self.name,
            "plantingAreas": [area.name for area in self.areas],
            "plantGroups": [planting.common_name for planting in self.plantings],
        }


def stored_care_note_garden(garden: Garden) -> CareNoteGarden:
    area_ids = {area.id: area.external_id for area in garden.growing_areas}
    return CareNoteGarden(
        name=garden.name,
        areas=tuple(CareNoteArea(area.external_id, area.name) for area in garden.growing_areas),
        plantings=tuple(
            CareNotePlanting(planting.external_id, planting.common_name, area_ids.get(planting.growing_area_id))
            for planting in garden.plantings
        ),
    )


def check_client_today(today: date, server_today: date) -> None:
    # One day each way covers UTC-12 to UTC+14 around the server's UTC date.
    # It rejects an implausible clock; it cannot prove the browser's date (ADR-0058).
    if abs((today - server_today).days) > 1:
        raise HTTPException(
            status_code=422,
            detail="Your device date is more than a day away from today. Check your device clock and try again.",
        )


def care_note_draft(
    session: Session,
    workspace_id: str,
    garden_id: str,
    payload: CareNoteDraftRequest,
    extractor: CareNoteExtractor,
    server_today: date,
) -> dict:
    check_client_today(payload.today, server_today)
    workspace = load_workspace(session, workspace_id)
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    stored_garden = next((garden for garden in workspace.gardens if garden.external_id == garden_id), None)
    if stored_garden is None:
        raise HTTPException(status_code=404, detail="Garden not found in this workspace")

    garden = stored_care_note_garden(stored_garden)
    try:
        extraction = extractor.extract(payload.note, garden.model_context(), payload.today)
    except CareNoteProviderError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    return draft_from_extraction(garden, payload.note, extraction, payload.today)


ALL_GARDENS_NOT_PUBLIC = "The demo records care for the example garden only. Choose a target in it before saving."


def draft_from_extraction(
    garden: CareNoteGarden,
    note: str,
    extraction: CareNoteExtraction,
    today: date,
    *,
    allow_all_gardens: bool = True,
) -> dict:
    """Apply ADR-0058's draft rules to one model extraction."""
    if extraction.kind != "completed":
        # Only a completed event becomes a draft; the gardener can still enter one by hand.
        return {"kind": extraction.kind, "note": note, "targetScope": None, "reviewNotes": [NOT_COMPLETED_MESSAGES[extraction.kind]]}

    # Check the wording behind a garden-wide target before any filling or matching.
    # The date first, in one step, so a cleared date is never filled back in.
    extraction = settle_care_note_date(extraction, note, today)
    extraction = drop_unsupported_garden_scope(extraction, note)
    extraction = complete_known_care_note_fields(extraction, note, garden.model_context(), today)
    review_notes: list[str] = []
    if extraction.type is None:
        review_notes.append("Choose a care type before saving.")
    if extraction.date is None:
        review_notes.append("Choose the care date before saving.")
    if extraction.target_scope == "all-gardens" and not allow_all_gardens:
        # The public demo works on one example garden (ADR-0059).
        target = None
        review_notes.append(ALL_GARDENS_NOT_PUBLIC)
    else:
        target = resolve_care_note_target(garden, extraction.target_scope, extraction.target_name)
        if target is None:
            review_notes.append(
                "Choose a target because the note did not match one garden item."
                if extraction.target_name
                else "Choose a target before saving."
            )

    return {
        "kind": extraction.kind,
        "type": extraction.type,
        "date": extraction.date,
        "note": note,
        **(target or {"targetScope": None}),
        **(
            {
                "fertilizerProduct": extraction.fertilizer_product,
                "fertilizerAmount": extraction.fertilizer_amount,
                "fertilizerUnit": extraction.fertilizer_unit,
            }
            if extraction.type == "fertilizing"
            else {}
        ),
        "reviewNotes": review_notes,
    }


def plant_health_assessment(
    session: Session,
    workspace_id: str,
    garden_id: str,
    payload: PlantHealthAssessmentRequest,
    assessor: PlantHealthAssessor,
) -> dict:
    workspace = load_workspace(session, workspace_id)
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    garden = next((garden for garden in workspace.gardens if garden.external_id == garden_id), None)
    if garden is None:
        raise HTTPException(status_code=404, detail="Garden not found in this workspace")
    return assessor.assess(
        payload.symptoms,
        payload.severity,
        payload.photo_count,
        {
            "name": garden.name,
            "plantingAreas": [area.name for area in garden.growing_areas],
            "plantGroups": [planting.common_name for planting in garden.plantings],
        },
    ).model_dump(by_alias=True)


def plant_knowledge_answer(
    session: Session,
    workspace_id: str,
    payload: PlantKnowledgeQuestion,
    embedding_client: EmbeddingClient,
    answerer: PlantKnowledgeAnswerer,
) -> dict:
    workspace = load_workspace(session, workspace_id)
    if workspace is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    garden = None
    if payload.garden_id:
        garden = next((candidate for candidate in workspace.gardens if candidate.external_id == payload.garden_id), None)
        if garden is None:
            raise HTTPException(status_code=422, detail="gardenId must reference a garden in this workspace")

    seed_knowledge_cards(session)
    chunks = list(
        session.scalars(
            select(KnowledgeChunk)
            .options(selectinload(KnowledgeChunk.source))
            .order_by(KnowledgeChunk.position)
        )
    )
    missing_embeddings = [chunk for chunk in chunks if chunk.embedding_model != embedding_client.model or chunk.embedding is None]
    if missing_embeddings:
        for chunk, embedding in zip(missing_embeddings, embedding_client.embed([chunk.content for chunk in missing_embeddings]), strict=True):
            chunk.embedding = embedding
            chunk.embedding_model = embedding_client.model
        session.commit()

    query_embedding = embedding_client.embed([payload.question])[0]
    evidence = retrieve_knowledge(session, chunks, query_embedding)
    if not evidence or cosine_similarity(query_embedding, evidence[0].embedding) < 0.2:
        return PlantKnowledgeAnswer(
            answer="The current Plant Knowledge library does not contain enough evidence for that question. Add the plant name, symptom, timing, and recent care details, or consult a local plant diagnostic service.",
            confidence="low",
            followUpQuestions=["Which plant is affected?", "What changed first, and when did it begin?"],
            citations=[],
        ).model_dump(by_alias=True)

    garden_context = None if garden is None else {
        "name": garden.name,
        "plantingAreas": [area.name for area in garden.growing_areas],
        "plantGroups": [planting.common_name for planting in garden.plantings],
    }
    draft = answerer.answer(
        payload.question,
        garden_context,
        [{"title": chunk.source.title, "publisher": chunk.source.publisher, "content": chunk.content} for chunk in evidence],
    )
    citations = []
    seen_source_keys: set[str] = set()
    for chunk in evidence:
        if chunk.source.source_key in seen_source_keys:
            continue
        seen_source_keys.add(chunk.source.source_key)
        citations.append({
            "sourceKey": chunk.source.source_key,
            "title": chunk.source.title,
            "publisher": chunk.source.publisher,
            "sourceUrl": chunk.source.source_url,
            "reviewedOn": chunk.source.reviewed_on,
            "excerpt": chunk.content,
        })
    return PlantKnowledgeAnswer(
        **draft.model_dump(by_alias=True),
        citations=citations,
    ).model_dump(by_alias=True)


def seed_knowledge_cards(session: Session) -> None:
    existing_keys = set(session.scalars(select(KnowledgeSource.source_key)))
    for position, card in enumerate(SEED_KNOWLEDGE_CARDS):
        if card.source_key in existing_keys:
            continue
        source = KnowledgeSource(
            source_key=card.source_key,
            title=card.title,
            publisher=card.publisher,
            source_url=card.source_url,
            reviewed_on=card.reviewed_on,
        )
        source.chunks.append(
            KnowledgeChunk(
                external_id=f"{card.source_key}-summary",
                position=position,
                content=card.content,
                tags=card.tags,
            )
        )
        session.add(source)
    session.commit()


def retrieve_knowledge(session: Session, chunks: list[KnowledgeChunk], query_embedding: list[float]) -> list[KnowledgeChunk]:
    if session.bind and session.bind.dialect.name == "postgresql":
        return list(
            session.scalars(
                select(KnowledgeChunk)
                .where(KnowledgeChunk.embedding.is_not(None))
                .options(selectinload(KnowledgeChunk.source))
                .order_by(KnowledgeChunk.embedding.cosine_distance(query_embedding))
                .limit(4)
            )
        )
    return sorted(
        [chunk for chunk in chunks if chunk.embedding is not None],
        key=lambda chunk: cosine_similarity(query_embedding, chunk.embedding),
        reverse=True,
    )[:4]


def cosine_similarity(left: list[float], right) -> float:
    right_values = list(right)
    denominator = sqrt(sum(value * value for value in left)) * sqrt(sum(value * value for value in right_values))
    if not denominator:
        return 0
    return sum(left_value * right_value for left_value, right_value in zip(left, right_values, strict=True)) / denominator


def resolve_care_note_target(garden: CareNoteGarden, target_scope: str | None, target_name: str | None) -> dict | None:
    """The unique garden item a draft names, or None so the gardener chooses."""
    if target_scope == "all-gardens":
        return {"targetScope": "all-gardens"}
    if target_scope == "garden":
        return {"targetScope": "garden"}
    if target_scope is None or not target_name:
        return None
    normalized_name = target_name.casefold()
    if target_scope == "planting-area":
        matches = [area for area in garden.areas if area.name.casefold() == normalized_name]
        if len(matches) == 1:
            return {
                "targetScope": "planting-area",
                "growingAreaId": matches[0].id,
                "growingAreaName": matches[0].name,
            }
    if target_scope == "plant-group":
        matches = [planting for planting in garden.plantings if planting.common_name.casefold() == normalized_name]
        if len(matches) == 1:
            area = next((area for area in garden.areas if area.id == matches[0].growing_area_id), None)
            return {
                "targetScope": "plant-group",
                "plantingRecordId": matches[0].id,
                "plantingRecordName": f"{matches[0].common_name} · {area.name if area else 'Planting area'}",
            }
    return None


def write_workspace(workspace: Workspace, payload: WorkspaceImport) -> None:
    workspace.schema_version = payload.version
    workspace.selected_garden_external_id = payload.selected_garden_id
    workspace.seed_settings = payload.seed_settings.model_dump(by_alias=True) if payload.seed_settings else None
    workspace.gardens.clear()
    workspace.care_events.clear()
    workspace.care_tasks.clear()
    session = Session.object_session(workspace)
    if session is None:
        raise RuntimeError("Workspace must be attached to a session")
    session.flush()
    for position, event_input in enumerate(payload.care_events):
        workspace.care_events.append(
            WorkspaceCareEvent(
                external_id=event_input.id,
                position=position,
                event_type=event_input.type,
                occurred_on=event_input.date,
                note=event_input.note,
                **event_input.care_details(),
            )
        )
    for position, task_input in enumerate(payload.care_tasks):
        workspace.care_tasks.append(
            WorkspaceCareTask(
                external_id=task_input.id,
                position=position,
                task_type=task_input.type,
                due_date=task_input.due_date,
                note=task_input.note,
                repeat_interval_days=task_input.repeat_interval_days,
                **task_input.care_details(),
            )
        )
    for garden_position, garden_input in enumerate(payload.gardens):
        garden = Garden(
            external_id=garden_input.id,
            position=garden_position,
            name=garden_input.name,
            plan_width_meters=garden_input.plan.width_meters,
            plan_depth_meters=garden_input.plan.depth_meters,
        )
        workspace.gardens.append(garden)
        areas: dict[str, GrowingArea] = {}
        for position, area_input in enumerate(garden_input.growing_areas):
            area = GrowingArea(
                external_id=area_input.id,
                position=position,
                name=area_input.name,
                kind=area_input.kind,
                plan_x=area_input.plan_placement.x,
                plan_y=area_input.plan_placement.y,
                plan_rotation_degrees=area_input.plan_placement.rotation_degrees,
                layout=area_input.layout.model_dump(by_alias=True, exclude_none=True) if area_input.layout else None,
            )
            garden.growing_areas.append(area)
            areas[area_input.id] = area
        for position, planting_input in enumerate(garden_input.plantings):
            garden.plantings.append(
                Planting(
                    external_id=planting_input.id,
                    position=position,
                    common_name=planting_input.common_name,
                    plant_type=planting_input.plant_type,
                    variety=planting_input.variety,
                    crop_family=planting_input.crop_family,
                    quantity=planting_input.quantity,
                    planting_date=planting_input.planting_date,
                    is_active=planting_input.is_active,
                    growing_area=areas[planting_input.growing_area_id],
                )
            )
        for plan_input in garden_input.season_plans:
            season_plan = SeasonPlan(
                external_id=plan_input.id,
                season_year=plan_input.season_year,
            )
            garden.season_plans.append(season_plan)
            for position, planting_input in enumerate(plan_input.plantings):
                season_plan.plantings.append(
                    PlannedPlanting(
                        external_id=planting_input.id,
                        position=position,
                        common_name=planting_input.common_name,
                        plant_type=planting_input.plant_type,
                        variety=planting_input.variety,
                        crop_family=planting_input.crop_family,
                        growing_area=areas[planting_input.growing_area_id],
                    )
                )
        for position, event_input in enumerate(garden_input.care_events):
            garden.care_events.append(
                CareEvent(
                    external_id=event_input.id,
                    position=position,
                    event_type=event_input.type,
                    occurred_on=event_input.date,
                    note=event_input.note,
                    **event_input.care_details(),
                    **target_fields(event_input),
                )
            )
        for position, task_input in enumerate(garden_input.care_tasks):
            garden.care_tasks.append(
                CareTask(
                    external_id=task_input.id,
                    position=position,
                    task_type=task_input.type,
                    due_date=task_input.due_date,
                    note=task_input.note,
                    repeat_interval_days=task_input.repeat_interval_days,
                    **task_input.care_details(),
                    **target_fields(task_input),
                )
            )
        for position, health_input in enumerate(garden_input.health_records):
            garden.health_records.append(
                HealthRecord(
                    external_id=health_input.id,
                    position=position,
                    observed_on=health_input.observed_on,
                    symptoms=health_input.symptoms,
                    severity=health_input.severity,
                    photo_paths=health_input.photo_paths,
                    assessment=health_input.assessment.model_dump(by_alias=True) if health_input.assessment else None,
                    **target_fields(health_input),
                )
            )


def target_fields(record):
    return {
        "target_scope": record.target_scope,
        "growing_area_external_id": record.growing_area_id,
        "growing_area_name_snapshot": record.growing_area_name,
        "target_area_deleted": record.target_area_deleted,
        "planting_external_id": record.planting_record_id,
        "planting_name_snapshot": record.planting_record_name,
        "target_planting_deleted": record.target_planting_record_deleted,
    }


def workspace_response(workspace: Workspace) -> dict:
    return {
        "workspaceId": workspace.id,
        "version": 10,
        "revision": workspace.revision,
        "selectedGardenId": workspace.selected_garden_external_id,
        "gardens": [garden_response(garden) for garden in workspace.gardens],
        "careEvents": [workspace_care_event_response(event) for event in workspace.care_events],
        "careTasks": [workspace_care_task_response(task) for task in workspace.care_tasks],
        **({"seedSettings": workspace.seed_settings} if workspace.seed_settings else {}),
    }


def garden_response(garden: Garden) -> dict:
    return {
        "id": garden.external_id,
        "name": garden.name,
        "plan": {"widthMeters": garden.plan_width_meters, "depthMeters": garden.plan_depth_meters},
        "growingAreas": [
            {
                "id": area.external_id,
                "name": area.name,
                "kind": area.kind,
                "planPlacement": {"x": area.plan_x, "y": area.plan_y, "rotationDegrees": area.plan_rotation_degrees},
                **({"layout": area.layout} if area.layout is not None else {}),
            }
            for area in garden.growing_areas
        ],
        "plantings": [
            {
                "id": planting.external_id,
                "commonName": planting.common_name,
                **({"plantType": planting.plant_type} if planting.plant_type is not None else {}),
                **({"variety": planting.variety} if planting.variety is not None else {}),
                "cropFamily": planting.crop_family,
                "quantity": planting.quantity,
                "plantingDate": planting.planting_date.isoformat(),
                "growingAreaId": planting.growing_area.external_id,
                "isActive": planting.is_active,
            }
            for planting in garden.plantings
        ],
        "seasonPlans": [
            {
                "id": plan.external_id,
                "seasonYear": plan.season_year,
                "plantings": [
                    {
                        "id": planting.external_id,
                        "commonName": planting.common_name,
                        **({"plantType": planting.plant_type} if planting.plant_type is not None else {}),
                        **({"variety": planting.variety} if planting.variety is not None else {}),
                        "cropFamily": planting.crop_family,
                        "growingAreaId": planting.growing_area.external_id,
                    }
                    for planting in plan.plantings
                ],
            }
            for plan in garden.season_plans
        ],
        "careEvents": [care_event_response(event) for event in garden.care_events],
        "careTasks": [care_task_response(task) for task in garden.care_tasks],
        "healthRecords": [health_record_response(record) for record in garden.health_records],
    }


def target_response(record) -> dict:
    fields = {"targetScope": record.target_scope}
    if record.growing_area_external_id is not None:
        fields.update(
            {
                "growingAreaId": record.growing_area_external_id,
                "growingAreaName": record.growing_area_name_snapshot,
                **({"targetAreaDeleted": record.target_area_deleted} if record.target_area_deleted is not None else {}),
            }
        )
    if record.planting_external_id is not None:
        fields.update(
            {
                "plantingRecordId": record.planting_external_id,
                "plantingRecordName": record.planting_name_snapshot,
                **({"targetPlantingRecordDeleted": record.target_planting_deleted} if record.target_planting_deleted is not None else {}),
            }
        )
    return fields


# Column name to API field for the optional care details (ADR-0085).
CARE_DETAIL_RESPONSE_FIELDS = {
    "fertilizer_product": "fertilizerProduct",
    "fertilizer_amount": "fertilizerAmount",
    "fertilizer_unit": "fertilizerUnit",
    "plant_name": "plantName",
    "plant_count": "plantCount",
    "prune_detail": "pruneDetail",
    "pest_problem": "pestProblem",
    "pest_treatment": "pestTreatment",
}


def care_details_response(record) -> dict:
    """Only the details a record or task actually has, so unset fields stay out of the JSON."""
    return {name: getattr(record, column) for column, name in CARE_DETAIL_RESPONSE_FIELDS.items() if getattr(record, column) is not None}


def care_event_response(event: CareEvent) -> dict:
    return {
        "id": event.external_id,
        "type": event.event_type,
        "date": event.occurred_on.isoformat(),
        "note": event.note,
        **target_response(event),
        **care_details_response(event),
    }


def care_task_response(task: CareTask) -> dict:
    return {
        "id": task.external_id,
        "type": task.task_type,
        "dueDate": task.due_date.isoformat(),
        "note": task.note,
        **target_response(task),
        **({"repeatIntervalDays": task.repeat_interval_days} if task.repeat_interval_days is not None else {}),
        **care_details_response(task),
    }


def health_record_response(record: HealthRecord) -> dict:
    return {
        "id": record.external_id,
        "observedOn": record.observed_on.isoformat(),
        "symptoms": record.symptoms,
        "severity": record.severity,
        "photoPaths": record.photo_paths,
        **target_response(record),
        **({"assessment": record.assessment} if record.assessment is not None else {}),
    }


def workspace_care_event_response(event: WorkspaceCareEvent) -> dict:
    return {
        "id": event.external_id,
        "type": event.event_type,
        "date": event.occurred_on.isoformat(),
        "note": event.note,
        "targetScope": "all-gardens",
        **care_details_response(event),
    }


def workspace_care_task_response(task: WorkspaceCareTask) -> dict:
    return {
        "id": task.external_id,
        "type": task.task_type,
        "dueDate": task.due_date.isoformat(),
        "note": task.note,
        "targetScope": "all-gardens",
        **({"repeatIntervalDays": task.repeat_interval_days} if task.repeat_interval_days is not None else {}),
        **care_details_response(task),
    }
