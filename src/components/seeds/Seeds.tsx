"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FeedbackForm, FormField } from "@/components/forms/FormFeedback";
import { Button } from "@/components/ui/Button";
import { calendarLabel } from "@/lib/careLabels";
import { createId, MAX_SEED_SHIFT_WEEKS, todayDate, type GardenWorkspace, type SeedSettings } from "@/lib/gardenWorkspace";
import {
  addSeedReminder, applySeedSettings, recordSowing, removeSeedReminder, seedCities, seedCrops, seedRows, seedTimeline, seedYear,
  suggestedSeedCrops, undoSowing, type SeedCrop, type SeedRow, type SeedSowing,
} from "@/lib/seedCalendar";
import { careHistoryPath } from "@/lib/workspaceRoutes";
import styles from "./Seeds.module.css";

type SeedsProps = {
  workspace: GardenWorkspace;
  onUpdate: (update: (workspace: GardenWorkspace) => GardenWorkspace) => void;
};

/**
 * Seeds (ADR-0090): when to start each chosen vegetable indoors. One row and one bar per crop, and
 * one line for today across all of them. Reminders and records are Care tasks and events.
 */
export function Seeds({ workspace, onUpdate }: SeedsProps) {
  const today = todayDate();
  const settings = workspace.seedSettings;
  const rows = settings ? seedRows(workspace, settings, today) : [];
  const [picking, setPicking] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  // Moving between the picker and the calendar moves focus to the new view's title.
  const showsPicker = picking || !rows.length;
  const shown = useRef(showsPicker);
  useEffect(() => {
    if (shown.current !== showsPicker) heading.current?.focus();
    shown.current = showsPicker;
  }, [showsPicker]);

  const save = (next: SeedSettings) => onUpdate((current) => applySeedSettings(current, next, today));
  return <div className={styles.page}>
    {!settings || showsPicker ? <SeedPicker
      settings={settings}
      suggested={suggestedSeedCrops(workspace.gardens, today)}
      headingRef={heading}
      onSave={(next) => { save(next); setPicking(false); }}
      onCancel={rows.length ? () => setPicking(false) : undefined}
    /> : <SeedCalendar settings={settings} rows={rows} today={today} headingRef={heading} onUpdate={onUpdate} onSettings={save} onPick={() => setPicking(true)} />}
  </div>;
}

/** The crop's photo (sources in design/source-photos/CREDITS.md); its name always stands beside it. */
function CropPicture({ crop, size }: { crop: SeedCrop; size: "row" | "band" | "tile" }) {
  // The files are 240 px squares of 3 to 13 KB, so they need no image service.
  // eslint-disable-next-line @next/next/no-img-element
  return <span className={styles.picture} data-size={size}><img src={`/seeds/${crop.id}.webp`} alt="" width={240} height={240} /></span>;
}

const shortDate = (date: string) => calendarLabel(date, { month: "short", day: "numeric" });
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const span = (days: number) => days === 1 ? "1 day" : days < 14 ? `${days} days` : `${Math.round(days / 7)} weeks`;
const names = (rows: SeedRow[]) => rows.map(({ crop }) => crop.name.toLowerCase()).join(" and ");

function bandText(rows: SeedRow[], today: string) {
  const ready = rows.filter(({ status }) => status === "now");
  const soon = rows.filter(({ status }) => status === "soon");
  const next = soon.filter(({ from }) => from === soon[0].from);
  const title = !ready.length ? "Nothing to sow today" : ready.length > 2 ? `Sow these ${ready.length} now` : `Sow ${names(ready)} now`;
  const line = next.length ? `Next: ${next.length > 2 ? `${next.length} vegetables` : names(next)}, in ${span(daysBetween(today, next[0].from))}`
    : ready.length ? "" : "That was the last one this spring.";
  return { ready, title, line };
}

function statusText({ status, from, to, sownOn }: SeedRow, today: string) {
  if (status === "sown") return `Sown ${shortDate(sownOn!)}`;
  if (status === "soon") return `Starts in ${span(daysBetween(today, from))}`;
  if (status === "past") return `Ended ${span(daysBetween(to, today))} ago`;
  return today === to ? "Sow now, last day" : `Sow now, ${span(daysBetween(today, to))} left`;
}

const shiftChoices = Array.from({ length: MAX_SEED_SHIFT_WEEKS * 2 + 1 }, (_, index) => index - MAX_SEED_SHIFT_WEEKS);
const shiftLabel = (weeks: number) => weeks === 0 ? "like the city" : `${Math.abs(weeks)} ${Math.abs(weeks) === 1 ? "week" : "weeks"} ${weeks < 0 ? "earlier" : "later"}`;

function SeedCalendar({ settings, rows, today, headingRef, onUpdate, onSettings, onPick }: {
  settings: SeedSettings;
  rows: SeedRow[];
  today: string;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onUpdate: SeedsProps["onUpdate"];
  onSettings: (settings: SeedSettings) => void;
  onPick: () => void;
}) {
  // Sowings made while the page is open can be undone here; older ones are edited in Care.
  const [sowings, setSowings] = useState<Record<string, SeedSowing>>({});
  const [announcement, setAnnouncement] = useState("");
  const { ready, title, line } = bandText(rows, today);
  const { months, position } = seedTimeline(rows);
  const now = position(today);
  const seen = Math.min(100, Math.max(0, now));
  const showsToday = now >= 0 && now < 100;

  const sow = (row: SeedRow) => {
    const eventId = createId("care");
    onUpdate((current) => {
      const live = seedRows(current, settings, today).find(({ crop }) => crop === row.crop);
      if (!live) return current;
      const { workspace, sowing } = recordSowing(current, live, today, eventId);
      setSowings((made) => ({ ...made, [row.crop.id]: sowing }));
      return workspace;
    });
    setAnnouncement(`${row.crop.name} recorded in Care as sown today.`);
  };
  const undo = (row: SeedRow) => {
    onUpdate((current) => undoSowing(current, sowings[row.crop.id]));
    setSowings((made) => Object.fromEntries(Object.entries(made).filter(([id]) => id !== row.crop.id)));
    setAnnouncement(`${row.crop.name} sowing removed.`);
  };
  const remind = (row: SeedRow) => {
    onUpdate((current) => row.reminder ? removeSeedReminder(current, row) : addSeedReminder(current, row, createId("care-task")));
    setAnnouncement(row.reminder ? `${row.crop.name} reminder removed.` : `${row.crop.name} reminder added to Care for ${shortDate(row.from)}.`);
  };
  /** One button per row, so it keeps keyboard focus when its action changes. */
  const action = (row: SeedRow) => {
    const { name } = row.crop;
    if (row.status === "sown") return sowings[row.crop.id] ? { text: "Undo", label: `Undo: ${name} sown`, run: () => undo(row) } : undefined;
    if (row.status === "soon") return row.reminder
      ? { text: "✓ In Care", label: `✓ In Care: ${name}. Remove the reminder`, run: () => remind(row) }
      : { text: "Remind me", label: `Remind me: ${name}`, run: () => remind(row) };
    return { text: "I sowed it", label: `I sowed it: ${name}`, primary: row.status === "now", run: () => sow(row) };
  };

  return <>
    <section className={styles.band} aria-labelledby="seeds-heading">
      <div>
        <p>Seeds · spring {seedYear(today)}</p>
        <h2 id="seeds-heading" ref={headingRef} tabIndex={-1}>{title}</h2>
        {line && <p>{line}</p>}
      </div>
      {ready.length > 0 && <div className={styles.ready}>{ready.map(({ crop }) => <CropPicture key={crop.id} crop={crop} size="band" />)}</div>}
    </section>

    <div className={styles.place}>
      <label htmlFor="seed-city">City</label>
      <select id="seed-city" value={settings.cityId} onChange={(event) => onSettings({ ...settings, cityId: event.target.value })}>
        {seedCities.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
      <label htmlFor="seed-shift">My garden is</label>
      <select id="seed-shift" value={settings.shiftWeeks} onChange={(event) => onSettings({ ...settings, shiftWeeks: Number(event.target.value) })}>
        {shiftChoices.map((weeks) => <option key={weeks} value={weeks}>{shiftLabel(weeks)}</option>)}
      </select>
      <Button shape="pill" className={styles.change} onClick={onPick}>Change vegetables</Button>
    </div>

    <section className={styles.sheet} aria-label="Sowing calendar">
      <div className={`${styles.row} ${styles.head}`} aria-hidden="true">
        <div className={styles.track}>
          {months.map((month) => <span key={month} className={styles.month} style={{ left: `${position(month)}%` }}>{calendarLabel(month, { month: "long" })}</span>)}
          {showsToday && <>
            <span className={styles.today} style={{ left: `clamp(30px, ${seen}%, calc(100% - 30px))` }}>Today</span>
            <span className={styles.line} style={{ left: `${seen}%` }} />
          </>}
        </div>
      </div>
      <ul>
        {rows.map((row) => {
          const { crop, from, to, status } = row;
          const start = position(from), end = position(to), dates = `${shortDate(from)} – ${shortDate(to)}`;
          const button = action(row);
          return <li key={crop.id} className={styles.row} data-status={status}>
            <CropPicture crop={crop} size="row" />
            <div className={styles.text}>
              <h3>{crop.name}</h3>
              <p className={styles.state}>{statusText(row, today)}</p>
              <p className={styles.visuallyHidden}>Sow indoors {shortDate(from)} to {shortDate(to)}</p>
            </div>
            <div className={styles.track} aria-hidden="true">
              <span className={styles.past} style={{ width: `${seen}%` }} />
              <span className={styles.bar} style={{ left: `${start}%`, width: `${end - start}%` }} />
              {/* Near the right edge the dates end with the bar, so they never leave the sheet. */}
              <span className={styles.dates} style={start > 60 ? { right: `${100 - end}%` } : { left: `${start}%` }}>{dates}</span>
              {showsToday && <span className={styles.line} style={{ left: `${seen}%` }} />}
            </div>
            <div className={styles.action}>
              {button && <Button shape="pill" variant={button.primary ? "primary" : "secondary"} aria-label={button.label} onClick={button.run}>{button.text}</Button>}
            </div>
          </li>;
        })}
      </ul>
    </section>
    <p className={styles.visuallyHidden} role="status">{announcement}</p>

    <div className={styles.foot}>
      <p>A guide from 30 years of weather, not a forecast. Temperatures: Data Source: Environment and Climate Change Canada. Weeks indoors: Rutgers NJAES FS787.</p>
      <Link href={careHistoryPath("all", "sowing")}>Past sowings in Care</Link>
    </div>
  </>;
}

function SeedPicker({ settings, suggested, headingRef, onSave, onCancel }: {
  settings?: SeedSettings;
  suggested: string[];
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onSave: (settings: SeedSettings) => void;
  onCancel?: () => void;
}) {
  const [cityId, setCityId] = useState(seedCities.some(({ id }) => id === settings?.cityId) ? settings!.cityId : "");
  const [crops, setCrops] = useState(() => (settings?.crops ?? suggested).filter((id) => seedCrops.some((crop) => crop.id === id)));
  const [error, setError] = useState("");
  // The calendar has its own city field, so changing vegetables asks only about vegetables.
  const asksCity = !onCancel;
  const save = () => {
    if (!crops.length) { setError("Choose at least one vegetable."); return; }
    onSave({ cityId, shiftWeeks: settings?.shiftWeeks ?? 0, crops: seedCrops.filter(({ id }) => crops.includes(id)).map(({ id }) => id) });
  };
  return <FeedbackForm className={styles.picker} onSubmit={save} error={error} notice="">
    <h2 ref={headingRef} tabIndex={-1} className={styles.pickerTitle}>What do you grow?</h2>
    {asksCity && <>
      <p className={styles.lede}>See when to start each vegetable indoors where you live.</p>
      <FormField id="seed-first-city" className={`field ${styles.cityField}`}>
        <label htmlFor="seed-first-city">City</label>
        <select id="seed-first-city" required value={cityId} onChange={(event) => setCityId(event.target.value)}>
          <option value="">Choose the closest city</option>
          {seedCities.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </FormField>
    </>}
    <fieldset className={styles.wall}>
      <legend className={styles.visuallyHidden}>Vegetables</legend>
      {seedCrops.map((crop) => {
        const checked = crops.includes(crop.id);
        return <label key={crop.id} className={styles.tile}>
          <input type="checkbox" checked={checked} onChange={() => { setCrops(checked ? crops.filter((id) => id !== crop.id) : [...crops, crop.id]); setError(""); }} />
          <CropPicture crop={crop} size="tile" />
          {crop.name}
        </label>;
      })}
    </fieldset>
    <div className={styles.pickerActions}>
      <Button type="submit" variant="primary" shape="pill">{crops.length ? `Show my ${crops.length === 1 ? "vegetable" : `${crops.length} vegetables`}` : "Show my vegetables"}</Button>
      {onCancel && <Button shape="pill" onClick={onCancel}>Cancel</Button>}
    </div>
  </FeedbackForm>;
}
