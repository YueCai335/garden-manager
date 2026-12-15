"use client";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import {
  applySeasonAction,
  cropFamily,
  cropName,
  familyLine,
  finalSeasonState,
  firstTry,
  HISTORY_YEARS,
  initialSeasonState,
  PLAN_YEAR,
  repeatLabel,
  repeatReason,
  seasonAreas,
  seasonColors,
  seasonDescription,
  seasonTimeline,
  type SeasonCrop,
  type SeasonState,
} from "./seasonScene";
import { plantingCropFamilyLabels } from "@/lib/gardenWorkspace";
import styles from "./SeasonPlannerShowcase.module.css";

type Props = {
  className?: string;
  index: number;
  feature: { id: string; label: string; title: string; links: { label: string; href: string }[]; steps: { title: string; text: string }[]; summary: string };
};

const cx = (...names: Array<string | false | null | undefined>) => names.filter(Boolean).join(" ");
const colorStyle = (crop: SeasonCrop) => ({ "--fill": seasonColors[crop].fill, "--stroke": seasonColors[crop].stroke }) as CSSProperties;
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const yearClass = [styles.y0, styles.y1, styles.y2];

function WarnIcon() {
  return <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.6l4.7 8.4H1.3z" /><path d="M6 5v2.2M6 8.6v.1" /></svg>;
}
function CheckIcon() {
  return <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.3l2.3 2.2 4.7-5" /></svg>;
}

/**
 * The Season Planner section of the landing page (ADR-0089): the AI Note section's strip and
 * step cards above a white stage with a rotation sheet of the backyard from the Garden Plan
 * section. Three seasons fill in, a tomato placed where tomatoes grew last season is flagged by
 * the app's own rotation check, and it moves to a bed that rested from nightshades while the rest
 * of the 2027 plan fills in. It plays once when the stage scrolls into view; Replay plays it again.
 * With reduced motion, or without IntersectionObserver, it shows the final plan.
 */
export function SeasonPlannerShowcase({ className, feature, index }: Props) {
  const [state, setState] = useState<SeasonState>(initialSeasonState);
  const [wire, setWire] = useState<{ d: string; x: number; y: number } | null>(null);
  const timers = useRef<number[]>([]);
  const stageRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const hitRef = useRef<HTMLSpanElement>(null);

  const stop = useCallback(() => {
    for (const timer of timers.current) window.clearTimeout(timer);
    timers.current = [];
  }, []);

  const showFinal = useCallback(() => { stop(); setState(finalSeasonState()); }, [stop]);

  const play = useCallback(() => {
    if (reducedMotion()) { showFinal(); return; }
    stop();
    setState(initialSeasonState);
    for (const { at, action } of seasonTimeline()) {
      timers.current.push(window.setTimeout(() => setState((current) => applySeasonAction(current, action)), at));
    }
  }, [showFinal, stop]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || reducedMotion() || typeof IntersectionObserver === "undefined") { showFinal(); return stop; }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      play();
    }, { threshold: 0.4 });
    observer.observe(stage);
    return () => { observer.disconnect(); stop(); };
  }, [play, showFinal, stop]);

  // The wire runs from the flagged plant back to the season that caused the flag, measured from
  // the real layout so it follows the sheet at every width.
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!state.flag || !sheet) { setWire(null); return; }
    const measure = () => {
      const chip = chipRef.current?.getBoundingClientRect();
      const hit = hitRef.current?.getBoundingClientRect();
      if (!chip || !hit || !chip.width) { setWire(null); return; }
      const box = sheet.getBoundingClientRect();
      const x1 = chip.left - box.left - 6;
      const y1 = chip.top - box.top + chip.height / 2;
      const x2 = hit.right - box.left + 4;
      const y2 = hit.top - box.top + hit.height / 2;
      const mid = (x1 + x2) / 2;
      setWire({ d: `M${x1} ${y1} C${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`, x: x2, y: y2 });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [state.flag]);

  const planned = Object.keys(state.plan).length;
  const [tryLink] = feature.links;
  const dataState = state.finished ? "finished" : state.flag ? "flagged" : state.years > 0 ? "playing" : "ready";

  return <article id={feature.id} className={cx(styles.band, className)} aria-labelledby={`feature-${feature.id}`}>
    <div className={styles.strip}>
      <div>
        <p className={styles.kicker}><span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>{feature.label}</p>
        <h2 id={`feature-${feature.id}`}>{feature.title}</h2>
      </div>
      <ol className={styles.steps}>
        {feature.steps.map((step, stepIndex) => <li key={step.title} className={cx(styles.step, state.active === stepIndex && styles.on, (state.finished || (state.active ?? 0) > stepIndex) && styles.done)}>
          <span className={styles.num} aria-hidden="true">{String(stepIndex + 1).padStart(2, "0")}</span>
          <div><b>{step.title}</b><p>{step.text}</p></div>
        </li>)}
      </ol>
    </div>

    <div ref={stageRef} className={styles.stage}>
      <div className={styles.head}>
        <b>Backyard</b><span>{seasonAreas.length} planting areas</span>
        <span className={styles.sample}>Sample garden<small>the backyard from 01</small></span>
      </div>

      <div ref={sheetRef} className={styles.sheet} role="img" aria-label={seasonDescription()} data-state={dataState}>
        <div className={styles.lane} aria-hidden="true" />
        <div className={cx(styles.row, styles.th)}>
          <span />
          <span>Planting area</span>
          {HISTORY_YEARS.map((year, yearIndex) => <span key={year} className={cx(styles.year, !state.finished && state.years === yearIndex + 1 && styles.lit)}>{year}</span>)}
          <div className={styles.laneHead}>
            <div>
              <p>Planting plan</p>
              <div className={styles.laneYear}>
                <strong>{PLAN_YEAR}</strong>
                <span>{planned} of {seasonAreas.length} planned{state.flag && <span className={styles.check}> · 1 to check</span>}</span>
              </div>
              <div className={styles.bar}><i style={{ width: `${(planned / seasonAreas.length) * 100}%` }} /></div>
            </div>
          </div>
        </div>

        {seasonAreas.map((area, row) => {
          const crop = state.plan[area.id];
          const flag = state.flag?.area === area.id ? state.flag : null;
          const fits = crop && state.fits.includes(area.id);
          return <div key={area.id} className={cx(styles.row, flag && styles.flagged)} data-area={area.id}>
            <span className={styles.idx}>{row + 1}</span>
            <span className={styles.area}><b>{area.name}</b><span>{area.kind}</span></span>
            {area.history.map((plant, yearIndex) => {
              const year = HISTORY_YEARS[yearIndex];
              const hit = flag?.year === year;
              const line = familyLine(plant);
              return <span key={year} ref={hit ? hitRef : undefined} data-year={year}
                className={cx(styles.cell, yearClass[yearIndex], yearIndex < state.years && styles.shown, hit && styles.hit, area.id === firstTry.area && state.scan === yearIndex && styles.scan)}
                style={colorStyle(plant)}>
                <i className={styles.dot} />{cropName(plant)}
                <small><span className={styles.long}>{line.long}</span><span className={styles.short}>{line.short}</span></small>
                <em>’{String(year).slice(2)}</em>
              </span>;
            })}
            <span className={styles.plan}>
              {crop
                ? <span key={`${area.id}-${crop}`} ref={flag ? chipRef : undefined} className={cx(styles.chip, state.moved === area.id && styles.glide)} style={colorStyle(crop)}><i className={styles.dot} />{cropName(crop)}</span>
                : <span className={styles.choose}>+ Choose a plant</span>}
            </span>
            <span className={styles.note}>
              {flag && <span className={cx(styles.tag, styles.repeat)}><WarnIcon /><span>{repeatLabel(flag)}</span><span className={styles.reason}> · {repeatReason(flag)}</span></span>}
              {!flag && fits && <span className={cx(styles.tag, styles.fits)}><CheckIcon /><span>Fits</span><span className={styles.reason}> · rested from {plantingCropFamilyLabels[cropFamily(crop)].toLocaleLowerCase()}</span></span>}
            </span>
          </div>;
        })}

        {wire && <svg className={styles.wire} data-part="wire" aria-hidden="true">
          <path d={wire.d} pathLength={1} />
          <circle cx={wire.x} cy={wire.y} r={3.5} />
        </svg>}
      </div>

      <div className={styles.footer}>
        <div className={styles.ctas}>
          <Link className={styles.solid} href={tryLink.href} aria-describedby={`feature-${feature.id}`}>{tryLink.label}</Link>
          <button type="button" className={styles.ghost} onClick={play}><span aria-hidden="true">↻</span>Replay</button>
        </div>
        <p className={cx(styles.summary, state.finished && styles.shown)}>{feature.summary}</p>
      </div>
    </div>
  </article>;
}
