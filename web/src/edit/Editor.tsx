import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { POPOVERS } from "../core/engine";
import { locale, t } from "../core/i18n";
import { Icon } from "../core/icons";
import { Boot, Logo } from "../core/logo";
import { allWidgets, BACKGROUND, SHOW_WHEN, TEXT_SIZE, widgetFor } from "../core/registry";
import { accentOf, actionMeta, api, deck, enabledPlugins, pageIndex, plugins, say, state, type Deck as DeckConfig, type Field, type Page, type Widget } from "../core/store";
import { isShown, place, tileStyle, useTheme } from "../deck/Deck";
import { AutomationStudio } from "./Automations";
import { Gestures, States } from "./Logic";
import { Extensions, QuickSettings } from "./Extensions";
import { Fields } from "./Fields";
import { Library } from "./Library";
import { actionLabels } from "./catalog";
import { PagesFromCatalogue } from "./Catalogue";
import { missingFields, WidgetSetup } from "./WidgetSetup";
import { Profiles } from "./Profiles";
import { Settings } from "./Settings";
import {
  addPage, carried, copied, copyWidget, currentPage, dialog, dialTop, duplicatePage, duplicateWidget, findWidget, fits, isDial, keySized, menu, moveWidget, mutate, onSurface, pasteWidget, patchWidget,
  panels, redo, removePage, removeWidget, saveNow, saving, seat, selected, shiftPage, showPanel, spotUnder, stepOf, steps, surface, undo,
} from "./model";
import { DeckLink, DeckPanel, DeckSetup, DeckStatus, KeyShots, levelOf, noteOf, openScreens, openStreamDeck } from "./StreamDeck";
import { AccessAsks } from "./Access";
import { AccentPicker, Modal, Select, Switch, ThemeField, Toast, Track } from "./ui";
import { ExtensionUpdates } from "./ExtensionUpdates";
import { WhatsNew } from "./WhatsNew";
import { editorColor, loadEditorAccent } from "../core/server";

const HUB = { w: 1024, h: 600 };
// One Stream Deck key with its share of the gap, and the case around the keys.
const KEY = 116, CASE = 26;
const SIZES: [number, number][] = [[1, 4], [2, 2], [4, 2], [2, 4], [4, 4], [8, 4], [2, 6]];
const units = (n: number) => (n / 2).toLocaleString(locale());

type Side = "left" | "right";
const PANEL_WIDTHS = "dashhub.editor.panelWidths";

function readPanelWidths(): Partial<Record<Side, number>> {
  try {
    const saved = JSON.parse(localStorage.getItem(PANEL_WIDTHS) ?? "{}");
    return Object.fromEntries((["left", "right"] as const)
      .filter((side) => typeof saved[side] === "number" && Number.isFinite(saved[side]))
      .map((side) => [side, Math.max(220, Math.min(800, saved[side]))]));
  } catch { return {}; }
}

function PanelResize({ side, onResize }: { side: Side; onResize: (side: Side, width: number) => void }) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  useEffect(() => {
    const stop = () => { drag.current = null; };
    window.addEventListener("resize", stop);
    window.addEventListener("blur", stop);
    return () => { window.removeEventListener("resize", stop); window.removeEventListener("blur", stop); };
  }, []);
  const panel = () => document.querySelector<HTMLElement>(`.ed-${side}`);
  const label = t(side === "left" ? "editor.library" : "editor.selection_settings");
  return <div class={`ed-resize ${side}`} role="separator" aria-label={label} aria-orientation="vertical" tabindex={0}
    onPointerDown={(e) => {
      if (e.button !== 0) return;
      const width = panel()?.getBoundingClientRect().width;
      if (!width) return;
      drag.current = { x: e.clientX, width };
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    }}
    onPointerMove={(e) => {
      if (drag.current) onResize(side, drag.current.width + (e.clientX - drag.current.x) * (side === "left" ? 1 : -1));
    }}
    onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
    onKeyDown={(e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      e.stopPropagation();
      const delta = (e.key === "ArrowRight" ? 16 : -16) * (side === "left" ? 1 : -1);
      onResize(side, (panel()?.getBoundingClientRect().width ?? 320) + delta);
    }} />;
}

function openDialog(name: "plugins" | "settings" | "automations" | "profiles") {
  dialog.value = null;
  queueMicrotask(() => (dialog.value = name));
}

const EDGES: Record<string, [number, number, number, number]> = {
  n: [0, 1, 0, 0], s: [0, 0, 0, 1], w: [1, 0, 0, 0], e: [0, 0, 1, 0],
  nw: [1, 1, 0, 0], ne: [0, 1, 1, 0], sw: [1, 0, 0, 1], se: [0, 0, 1, 1],
};

type Ghost = { id: string; x: number; y: number; w: number; h: number; ok: boolean };

function Stage({ page }: { page: Page }) {
  const keys = page.target === "streamdeck";
  const frame = keys ? { w: page.cols * KEY + CASE * 2, h: page.rows * KEY + CASE * 2 } : HUB;
  const gap = keys ? 0 : 8, step = stepOf(page);
  const snap = (n: number) => Math.round(n / step) * step;
  const wrap = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const live = useRef<Ghost | null>(null);

  useLayoutEffect(() => {
    const el = wrap.current!;
    const fit = () => setScale(Math.max(0, Math.min(1.25, (el.clientWidth - 56) / frame.w, (el.clientHeight - (keys ? 250 : 96)) / frame.h)));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [frame.w, frame.h]);

  // The grid spot a library item lands on: centred on the pointer, kept inside the page.
  const spotAt = (px: number, py: number, wide: number, high: number) => {
    const r = grid.current?.getBoundingClientRect();
    if (!r || px < r.left || px > r.right || py < r.top || py > r.bottom) return null;
    const { w, h } = keySized(page, { w: wide, h: high });
    const stepX = (r.width + gap * scale) / (page.cols * 2), stepY = (r.height + gap * scale) / (page.rows * 2);
    const x = Math.max(0, Math.min(snap((px - r.left) / stepX - w / 2), page.cols * 2 - w));
    const y = Math.max(0, Math.min(snap((py - r.top) / stepY - h / 2), page.rows * 2 - h));
    const box = seat(page, { x, y, w, h });
    return { ...box, ok: fits(page, box) };
  };
  spotUnder.find = spotAt;
  useEffect(() => () => void (spotUnder.find = null), []);
  const c = carried.value;
  const landing = c && spotAt(c.x, c.y, c.w, c.h);

  const begin = (e: PointerEvent, w: Widget, edge?: string) => {
    e.stopPropagation();
    if (e.button === 2) return;
    e.preventDefault();
    selected.value = w.id;
    showPanel("right", true);
    if (isDial(w)) return;
    const rect = grid.current!.getBoundingClientRect();
    const stepX = (rect.width + gap * scale) / (page.cols * 2), stepY = (rect.height + gap * scale) / (page.rows * 2);
    const from = { x: e.clientX, y: e.clientY };
    const [l, u, r, b] = edge ? EDGES[edge] : [0, 0, 0, 0];
    const onMove = (ev: PointerEvent) => {
      const dx = snap((ev.clientX - from.x) / stepX), dy = snap((ev.clientY - from.y) / stepY);
      let box = { x: w.x + dx, y: w.y + dy, w: w.w, h: w.h };
      if (edge) {
        const left = l ? Math.min(dx, w.w - step) : 0, top = u ? Math.min(dy, w.h - step) : 0;
        box = { x: w.x + left, y: w.y + top, w: Math.max(step, w.w - left + (r ? dx : 0)), h: Math.max(step, w.h - top + (b ? dy : 0)) };
        // On the touch strip an item only grows sideways.
        if (w.y >= dialTop(page)) box = { ...box, y: w.y, h: w.h };
      } else box = seat(page, box);
      live.current = { id: w.id, ...box, ok: fits(page, box, w.id) };
      setGhost(live.current);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      const g = live.current;
      live.current = null;
      setGhost(null);
      if (g?.ok && (g.x !== w.x || g.y !== w.y || g.w !== w.w || g.h !== w.h)) patchWidget(w.id, { x: g.x, y: g.y, w: g.w, h: g.h });
      else if (g && !g.ok) say(t("editor.that_spot_is_taken_or_goes"));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const tiles = (
    <div class={`grid ed-grid${keys ? " sd-grid" : ""}`} ref={grid} style={{ "--cols": page.cols * 2, "--rows": page.rows * 2 }}
      onContextMenu={(e) => {
        if (!copied.value) return;
        e.preventDefault();
        selected.value = null;
        menu.value = { x: e.clientX, y: e.clientY };
      }}>
      {page.widgets.map((w) => {
        const g = ghost?.id === w.id ? ghost : null;
        const Component = widgetFor(w.type);
        const dial = isDial(w);
        return (
          <div key={w.id} role="button" tabIndex={0}
            aria-label={dial ? t("streamdeck.dial_n", { n: w.x / 2 + 1 }) : t("editor.name_w_by_h", { name: w.label || w.type, w: units(w.w), h: units(w.h) })}
            class={`tile ed-tile${keys ? " sd-tile" : ""}${dial ? " sd-dial" : w.y >= dialTop(page) ? " sd-strip" : ""}${selected.value === w.id ? " sel" : ""}${g && !g.ok ? " bad" : ""}${g ? " moving" : ""}${isShown(w) ? "" : " cond-off"}`}
            style={{ ...place({ ...w, ...(g ?? {}) }), ...(keys ? {} : tileStyle(w)) }}
            onPointerDown={(e) => begin(e, w)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              selected.value = w.id;
              showPanel("right", true);
              if (!dial) menu.value = { x: e.clientX, y: e.clientY, id: w.id };
            }}
            onFocus={() => { selected.value = w.id; showPanel("right", true); }}>
            <div class="ed-inner">
              {keys ? <KeyShots page={page} w={{ ...w, ...(g ?? {}) }} />
                : Component ? <Component w={w} /> : <div class="missing"><Icon name="alert" size={22} /><span>{t("editor.extension_turned_off")}</span></div>}
            </div>
            {!dial && Object.keys(EDGES).map((edge) => <span key={edge} class={`ed-edge ed-${edge}`} onPointerDown={(e) => begin(e, w, edge)} />)}
            {g && <span class="ed-size">{units(g.w)} × {units(g.h)}</span>}
          </div>
        );
      })}
      {c && landing && (
        <div class={`ed-drop${landing.ok ? "" : " bad"}`} style={place(landing)} aria-hidden="true">
          <Icon name={c.icon} size={24} />
        </div>
      )}
      {!page.widgets.some((w) => !isDial(w)) && !c && <p class="ed-blank">{t("editor.this_page_is_empty_pick_an")}</p>}
    </div>
  );
  return (
    <div class={`stage${keys ? " sd-stage" : ""}`} ref={wrap} onPointerDown={(e) => { if (e.button !== 2) selected.value = null; }}>
      {keys && <DeckLink page={page.id} />}
      {keys && <DeckStatus />}
      <div class={`hub-frame deck-tint${keys ? " sd-frame" : ""}`} style={{ width: `${frame.w * scale}px`, height: `${frame.h * scale}px`, "--accent-raw": accentOf(deck.value!.theme) }}>
        {keys ? (
          <div class="sd" style={{ width: `${frame.w}px`, height: `${frame.h}px`, transform: `scale(${scale})`, "--k": scale }}>
            <div class="sd-keys" style={{ "--cols": page.cols, "--rows": page.rows }} aria-hidden="true">
              {Array.from({ length: page.cols * page.rows }, (_, i) => {
                const dial = i - (dialTop(page) / 2) * page.cols;
                return <i key={i} class={dial < 0 ? "" : dial < (deck.value!.streamdeck?.dials ?? 0) ? "sd-under" : "sd-off"} />;
              })}
            </div>
            {tiles}
          </div>
        ) : (
          <div class="hub" style={{ width: `${HUB.w}px`, height: `${HUB.h}px`, transform: `scale(${scale})`, "--k": scale }}>
            <nav class="rail" aria-label={t("editor.pages")}>
              {deck.value!.pages.map((p, i) => !p.target && (
                <button type="button" key={p.id} class={`rail-btn${i === pageIndex.value ? " on" : ""}`} aria-label={p.name} title={p.name}
                  aria-current={i === pageIndex.value ? "page" : undefined} onClick={() => { pageIndex.value = i; selected.value = null; }}>
                  <Icon name={p.icon} size={24} />
                </button>
              ))}
            </nav>
            <div class="page">{tiles}</div>
          </div>
        )}
      </div>
      <p class="stage-note">{t(keys ? "streamdeck.stage_note" : "editor.drag_an_item_to_move_it")}{dialTop(page) < Infinity && ` ${t("streamdeck.stage_note_dials")}`}</p>
    </div>
  );
}


const APPEARANCE = new Set(["icon", "iconOn", "iconSize", "showLabel", "bg", "bgOn", "size", "align", "direction", "showValue", "compact", "seek", "hours", "design", "textSize", "look"]);
const BEHAVIOUR = new Set(["actions", "holdActions", "holdTime", "doubleActions", "leftActions", "rightActions", "rules", "cycle", "expand", "sheet"]);
const BUTTON_LOGIC = new Set(["actions", "holdActions", "doubleActions", "leftActions", "rightActions", "rules", "cycle"]);

function Section({ title, children, closed }: { title: string; children: any; closed?: boolean }) {
  return (
    <details class="section" open={!closed}>
      <summary>{title}<Icon name="chevron-down" size={14} /></summary>
      <div class="section-body">{children}</div>
    </details>
  );
}

function Stepper({ label, value, min, max, text, step = 1, onChange }: { label: string; value: number; min: number; max: number; text?: string; step?: number; onChange: (v: number) => void }) {
  return (
    <div class="stepper">
      <span class="label">{label}</span>
      <button type="button" class="mini" aria-label={t("editor.decrease_label", { label })} disabled={value - step < min} onClick={() => onChange(value - step)}><Icon name="minus" size={14} /></button>
      <output>{text ?? units(value)}</output>
      <button type="button" class="mini" aria-label={t("editor.increase_label", { label })} disabled={value + step > max} onClick={() => onChange(value + step)}><Icon name="plus" size={14} /></button>
    </div>
  );
}

function DialPanel({ w }: { w: Widget }) {
  const meta = allWidgets().find((m) => m.type === "dial")!;
  const mode = w.mode ?? "follow";
  const patch = (p: Partial<Widget>) => patchWidget(w.id, p);
  return (
    <>
      <header class="insp-head">
        <span class="lib-icon"><Icon name={meta.icon} size={20} /></span>
        <span class="lib-text"><span>{t("streamdeck.dial_n", { n: w.x / 2 + 1 })}</span><span class="lib-hint">{t("streamdeck.title")}</span></span>
        {mode !== "follow" && <button type="button" class="mini danger" title={t("streamdeck.dial_reset")} aria-label={t("streamdeck.dial_reset")} onClick={() => removeWidget(w.id)}><Icon name="refresh" size={16} /></button>}
      </header>
      <Section title={t("streamdeck.dial_this_page")}>
        <Fields fields={meta.fields} values={w} onChange={patch} />
        <span class="hint">{t(`streamdeck.dial_hint_${mode}`)}</span>
      </Section>
      {mode === "actions" && <Section title={t("editor.behavior")}><Gestures w={w} onChange={patch} /></Section>}
    </>
  );
}

function WidgetPanel({ page, w }: { page: Page; w: Widget }) {
  const [setup, setSetup] = useState(false);
  const meta = allWidgets().find((m) => m.type === w.type);
  // On Stream Deck keys, a widget that shows more than its name can trade the large clear look for a styled one.
  const styled = page.target && !["button", "slider", "dial"].includes(w.type) && levelOf(w.type) !== "static";
  const fields: Field[] = [...(meta?.fields ?? []), ...(w.type === "text" ? [] : [TEXT_SIZE]), BACKGROUND,
    ...(styled ? [{ key: "look", label: t("streamdeck.look"), kind: "select", help: t("streamdeck.look_help"),
      choices: [["", t("streamdeck.look_clear")], ["styled", t("streamdeck.look_styled")]] } as Field] : [])];
  const owner = plugins.value.find((p) => p.id === (w.type.includes(".") ? w.type : w.control || w.actions?.[0]?.do || w.type).split(".")[0]);
  const needsSetup = owner && (!owner.enabled || missingFields(owner, w.type).length > 0);
  const groups: [string, Field[]][] = [
    [t("editor.content"), fields.filter((f) => !APPEARANCE.has(f.key) && !BEHAVIOUR.has(f.key))],
    [t("editor.behavior"), fields.filter((f) => BEHAVIOUR.has(f.key) && !(w.type === "button" && (BUTTON_LOGIC.has(f.key) || f.key === "holdTime")))],
    [t("editor.appearance"), fields.filter((f) => APPEARANCE.has(f.key))],
  ];
  const actionId = w.actions?.[0]?.do;
  const what = w.type === "button" ? actionLabels.value.get(actionId) ?? actionMeta.value.get(actionId)?.label ?? t("editor.button")
    : meta?.label ?? t("editor.extension_turned_off");
  const tryBox = (patch: Partial<Widget>) => {
    const box = { x: w.x, y: w.y, w: w.w, h: w.h, ...patch };
    if (fits(page, box, w.id)) patchWidget(w.id, patch);
    else say(t("editor.not_enough_room_there"));
  };
  return (
    <>
      <header class="insp-head">
        <span class="lib-icon"><Icon name={w.icon || meta?.icon || "alert"} size={20} /></span>
        <span class="lib-text"><span>{w.label || meta?.label || w.type}</span><span class="lib-hint">{what}</span></span>
        <button type="button" class="mini" title={t("editor.duplicate_ctrl_d")} aria-label={t("editor.duplicate")} onClick={() => duplicateWidget(w.id)}><Icon name="copy" size={16} /></button>
        <button type="button" class="mini danger" title={t("editor.delete_del")} aria-label={t("editor.delete")} onClick={() => removeWidget(w.id)}><Icon name="trash" size={16} /></button>
      </header>
      {page.target && levelOf(w.type) !== "full" && <p class="hint sd-note"><Icon name="info" size={16} /><span>{noteOf(w.type)}</span></p>}
      {w.y >= dialTop(page) && <p class="hint sd-note"><Icon name="info" size={16} /><span>{t("streamdeck.note_dial")}</span></p>}
      {needsSetup && owner && (
        <Section title={t("editor.widget_setup_required")}>
          <button type="button" class="btn" onClick={() => setSetup(true)}>{t("setup.configure_apps")}</button>
          {setup && <WidgetSetup key={owner.id} plugin={owner} type={w.type} close={() => setSetup(false)} done={() => {}} />}
        </Section>
      )}
      {groups.map(([title, list], i) => w.type === "button" && i === 1 ? (
        <>
          <Section key={title} title={title}>
            <Gestures w={w} onChange={(patch) => patchWidget(w.id, patch)}
              hold={<Fields fields={fields.filter((f) => f.key === "holdTime")} values={w} onChange={(patch) => patchWidget(w.id, patch)} />} />
            {list.length > 0 && <Fields fields={list} values={w} onChange={(patch) => patchWidget(w.id, patch)} />}
          </Section>
          <Section key="states" title={t("hub.states")} closed={!w.rules?.length}>
            <States w={w} onChange={(patch) => patchWidget(w.id, patch)} />
          </Section>
        </>
      ) : list.length > 0 && (
        <Section key={title} title={title}>
          <Fields fields={list} values={w} onChange={(patch) => patchWidget(w.id, patch)} />
        </Section>
      ))}
      {owner?.settings?.some((f) => f.quick) && (
        <Section title={t("editor.name_settings", { name: owner.name })}>
          <QuickSettings p={owner} />
          <span class="hint">{t("editor.these_settings_apply_to_the_whole")}</span>
        </Section>
      )}
      <Section title={t("editor.conditional_display")} closed={!w.showWhen?.path}>
        <Fields fields={[SHOW_WHEN]} values={w} onChange={(patch) => patchWidget(w.id, patch)} />
        <span class="hint">{t("logic.when_its_hidden_on_the_hub")}</span>
      </Section>
      <Section title={t("editor.size_and_position")} closed>
        <span class="chips">
          {SIZES.filter(([sw, sh]) => !page.target || (sw % 2 === 0 && sh % 2 === 0)).map(([sw, sh]) => (
            <button type="button" key={`${sw}-${sh}`} class={`chip${w.w === sw && w.h === sh ? " on" : ""}`} onClick={() => tryBox({ w: sw, h: sh })}>
              {units(sw)} × {units(sh)}
            </button>
          ))}
        </span>
        <div class="steppers">
          <Stepper label={t("editor.width")} value={w.w} min={stepOf(page)} max={page.cols * 2 - w.x} step={stepOf(page)} onChange={(v) => tryBox({ w: v })} />
          <Stepper label={t("editor.height")} value={w.h} min={stepOf(page)} max={page.rows * 2 - w.y} step={stepOf(page)} onChange={(v) => tryBox({ h: v })} />
          <Stepper label={t("editor.column")} value={w.x} min={0} max={page.cols * 2 - w.w} step={stepOf(page)} onChange={(v) => tryBox({ x: v })} />
          <Stepper label={t("editor.row")} value={w.y} min={0} max={page.rows * 2 - w.h} step={stepOf(page)} onChange={(v) => tryBox({ y: v })} />
        </div>
        <span class="hint">{t("editor.the_unit_is_one_button_0")}</span>
      </Section>
    </>
  );
}

const SHORTCUTS = { duplicate: "Ctrl+D", copy: "Ctrl+C", paste: "Ctrl+V" };

/** The menu of a tile, of a page tab, or of the grid (only Paste): opened by a right click, the Menu key or Shift+F10. */
function TileMenu({ at }: { at: { x: number; y: number; id?: string; page?: number } }) {
  const el = useRef<HTMLDivElement>(null);
  const pages = deck.value!.pages;
  const close = () => (menu.value = null);
  const [confirm, setConfirm] = useState(false);
  useLayoutEffect(() => {
    setConfirm(false);
    const pop = el.current!;
    pop.showPopover();
    const r = pop.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(at.x, innerWidth - r.width - 8))}px`;
    pop.style.top = `${Math.max(8, Math.min(at.y, innerHeight - r.height - 8))}px`;
    pop.querySelector("button")?.focus();
    window.addEventListener("scroll", close, true);
    window.addEventListener("wheel", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("wheel", close, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);
  const item = (icon: string, label: string, run: () => void, keys?: string, off?: boolean) => (
    <button type="button" role="menuitem" class="select-opt" disabled={off} onClick={() => { close(); run(); }}>
      <Icon name={icon} size={16} /><span class="select-text">{label}</span>{keys && <span class="select-hint">{keys}</span>}
    </button>
  );
  const id = at.id;
  const p = at.page;
  const same = pages.filter((x) => p !== undefined && x.target === pages[p]?.target);
  const spot = p === undefined ? -1 : same.indexOf(pages[p]);
  return (
    <div ref={el} popover="auto" role="menu" class="select-pop tile-menu" aria-label={t(p === undefined ? "editor.widget_menu" : "editor.page_menu")}
      onToggle={(e) => { if (e.newState === "closed") close(); }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const all = Array.from(el.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
        all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length]?.focus();
      }}>
      {p !== undefined && (
        <>
          {item("chevron-left", t("editor.move_left"), () => shiftPage(p, -1), undefined, spot === 0)}
          {item("chevron-right", t("editor.move_right"), () => shiftPage(p, 1), undefined, spot === same.length - 1)}
          {item("copy", t("editor.duplicate"), () => duplicatePage(p))}
          <hr />
          <button type="button" role="menuitem" class={`select-opt${confirm ? " danger" : ""}`} disabled={!pages[p]?.target && same.length < 2}
            onClick={() => { if (!confirm) return setConfirm(true); close(); removePage(p); }}>
            <Icon name="trash" size={16} /><span class="select-text">{confirm ? t("editor.confirm_q") : t("editor.delete_page")}</span>
          </button>
        </>
      )}
      {id && item("copy", t("editor.duplicate"), () => duplicateWidget(id), SHORTCUTS.duplicate)}
      {id && item("note", t("access.copy"), () => copyWidget(id), SHORTCUTS.copy)}
      {p === undefined && item("download", t("editor.paste"), pasteWidget, SHORTCUTS.paste, !copied.value)}
      {id && pages.filter(onSurface).length > 1 && <p class="select-group">{t("editor.move_to_page")}</p>}
      {id && pages.map((p, i) => i !== pageIndex.value && onSurface(p) && item(p.icon, p.name, () => moveWidget(id, i)))}
      {id && <hr />}
      {id && item("trash", t("editor.delete"), () => removeWidget(id), t("editor.key_del"))}
    </div>
  );
}

function PagePanel({ page }: { page: Page }) {
  const index = pageIndex.value;
  const same = deck.value!.pages.filter((p) => p.target === page.target);
  const spot = same.indexOf(page), count = same.length;
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setConfirm(false), [page.id]);
  const set = (patch: Partial<Page>) => mutate((d) => Object.assign(d.pages[index], patch));
  const resize = (patch: { cols?: number; rows?: number }) => {
    const next = { cols: page.cols, rows: page.rows, ...patch };
    if (page.widgets.some((w) => w.x + w.w > next.cols * 2 || w.y + w.h > next.rows * 2)) return say(t("editor.some_items_wouldnt_fit_move_them"));
    set(next);
  };
  return (
    <>
      <header class="insp-head">
        <span class="lib-icon"><Icon name={page.icon} size={20} /></span>
        <span class="lib-text"><span>{page.name}</span><span class="lib-hint">{page.widgets.length > 1 ? t("editor.page_n_items", { n: page.widgets.length }) : t("editor.page_n_item", { n: page.widgets.length })}</span></span>
      </header>
      <Section title={t("editor.page")}>
        <Fields fields={[{ key: "name", label: t("editor.name"), kind: "text" }, ...(page.target ? [] : [{ key: "icon", label: t("editor.icon_in_the_side_rail"), kind: "icon" }])]} values={page} onChange={set} />
      </Section>
      {page.target ? <DeckPanel /> : (
        <Section title={t("editor.grid")}>
          <div class="steppers">
            <Stepper label={t("editor.columns")} value={page.cols} min={2} max={12} text={String(page.cols)} onChange={(v) => resize({ cols: v })} />
            <Stepper label={t("editor.rows")} value={page.rows} min={2} max={8} text={String(page.rows)} onChange={(v) => resize({ rows: v })} />
          </div>
          <span class="hint">{t("editor.how_many_buttons_fit_across_and")}</span>
        </Section>
      )}
      <Section title={t("editor.order_and_delete")}>
        <div class="row wrap">
          <button type="button" class="btn" disabled={spot === 0} onClick={() => shiftPage(index, -1)}><Icon name="chevron-left" size={14} />{t("editor.move_left")}</button>
          <button type="button" class="btn" disabled={spot === count - 1} onClick={() => shiftPage(index, 1)}>{t("editor.move_right")}<Icon name="chevron-right" size={14} /></button>
          <button type="button" class="btn danger" disabled={!page.target && count < 2} onClick={() => (confirm ? removePage(index) : setConfirm(true))}>
            <Icon name="trash" size={14} />{confirm ? t("editor.confirm") : t("editor.delete_page")}
          </button>
        </div>
      </Section>
      <p class="empty">{t("editor.click_an_item_in_the_preview")}</p>
    </>
  );
}


export function Editor() {
  const [catalogueOpen, setCatalogueOpen] = useState(false);
  const [panelWidths, setPanelWidths] = useState(readPanelWidths);
  const resizePanel = (side: Side, width: number) => {
    const max = Math.min(800, window.innerWidth < 1180 ? Math.max(0, window.innerWidth - 40) : (window.innerWidth - 280) / 2);
    setPanelWidths((previous) => {
      const next = { ...previous, [side]: Math.round(Math.min(max, Math.max(Math.min(220, max), width))) };
      try { localStorage.setItem(PANEL_WIDTHS, JSON.stringify(next)); } catch { /* Storage may be unavailable. */ }
      return next;
    });
  };
  const d = deck.value;
  useTheme(d, editorColor(accentOf(d?.theme)));
  useEffect(loadEditorAccent, []);
  const [install, setInstall] = useState(() => new URLSearchParams(location.search).get("install") ?? undefined);
  useEffect(() => {
    const media = matchMedia("(max-width: 1179px)");
    let desktopPanels = media.matches ? null : { ...panels.peek() };
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        desktopPanels = { ...panels.peek() };
        if (panels.peek().left && panels.peek().right) panels.value = { left: true, right: false };
      } else {
        if (!desktopPanels) {
          try {
            const saved = JSON.parse(localStorage.getItem("dashhub.editor.panels") ?? "{}");
            desktopPanels = { left: saved.left !== false, right: saved.right !== false };
          } catch { desktopPanels = { left: true, right: true }; }
        }
        panels.value = desktopPanels;
      }
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  useEffect(() => {
    if (location.hash === "#automations") dialog.value = "automations";
    // Without popovers no list can open, so the owner has to hear it before hunting for a setting.
    if (!POPOVERS) say(t("editor.old_engine_toast"), { label: t("editor.settings"), run: () => openDialog("settings") });
    if (!install) return;
    history.replaceState(null, "", location.pathname);
    openDialog("plugins");
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const key = e.key.toLowerCase();
      // Undo anywhere in the editor, except where the browser undoes the typing itself.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === "z" || key === "y") && !el.closest("input, textarea, select, dialog, [contenteditable]")) {
        e.preventDefault();
        if (key === "y" || e.shiftKey) redo();
        else undo();
        return;
      }
      if (el.closest("input, textarea, select, dialog, [popover]") || dialog.value) return;
      const combo = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      if (combo && key === "v" && copied.value) {
        e.preventDefault();
        return pasteWidget();
      }
      if (!selected.value) return;
      const page = currentPage();
      const w = page?.widgets.find((x) => x.id === selected.value);
      if (!page || !w) return;
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (step) {
        e.preventDefault();
        const box = { x: w.x + step[0] * stepOf(page), y: w.y + step[1] * stepOf(page), w: w.w, h: w.h };
        if (!isDial(w) && fits(page, box, w.id)) patchWidget(w.id, { x: box.x, y: box.y });
      } else if (e.key === "Delete") removeWidget(w.id);
      else if (e.key === "Escape") selected.value = null;
      else if (combo && key === "d") {
        e.preventDefault();
        duplicateWidget(w.id);
      } else if (combo && key === "c" && !getSelection()?.toString()) {
        e.preventDefault();
        copyWidget(w.id);
      } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
        e.preventDefault();
        const r = document.querySelector(".ed-tile.sel")?.getBoundingClientRect();
        if (r) menu.value = { x: r.left + r.width / 2, y: r.top + r.height / 2, id: w.id };
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The page tabs fade on the side that still has tabs to scroll to, and the current tab stays in sight.
  const tabs = useRef<HTMLElement>(null);
  const fade = () => {
    const el = tabs.current;
    if (!el) return;
    el.classList.toggle("more-left", el.scrollLeft > 1);
    el.classList.toggle("more-right", el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  };
  useEffect(() => {
    const el = tabs.current;
    if (!el) return;
    el.querySelector(".pagetab.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    fade();
    const observer = new ResizeObserver(fade);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageIndex.value, d?.pages.length, dialog.value === "automations", panels.value, surface.value]);

  // The tabs of the surface being edited, each with its place in the deck's one list of pages.
  const tabsOf = (d?.pages ?? []).map((p, i) => ({ p, i })).filter(({ p }) => onSurface(p));
  const here = d?.pages[Math.min(pageIndex.value, (d?.pages.length ?? 1) - 1)];
  // The Stream Deck surface exists only while its extension is on.
  const keysOn = enabledPlugins.value.has("streamdeck");
  useEffect(() => {
    if (surface.value === "streamdeck" && !keysOn && plugins.value.length) openScreens();
    // An undo or an import can leave the editor on a page of the other surface.
    else if (here && !onSurface(here) && (surface.value === "screens" || tabsOf.length)) (surface.value === "screens" ? openScreens : openStreamDeck)();
  }, [here?.id, surface.value, tabsOf.length, keysOn]);

  // A tab dragged along the strip follows the pointer, and the others slide aside to show where it lands.
  const grab = (e: PointerEvent, from: number) => {
    const strip = tabs.current;
    if (e.button || !strip) return;
    const all = Array.from(strip.querySelectorAll<HTMLElement>(".pagetab"));
    const boxes = all.map((el) => el.getBoundingClientRect());
    const x0 = e.clientX;
    const scroll0 = strip.scrollLeft;
    const step = boxes[from].width + (parseFloat(getComputedStyle(strip).columnGap) || 0);
    let to = -1;
    const onMove = (ev: PointerEvent) => {
      if (to < 0 && Math.abs(ev.clientX - x0) < 6) return;
      const edge = strip.getBoundingClientRect();
      if (ev.clientX < edge.left + 28) strip.scrollLeft -= 14;
      else if (ev.clientX > edge.right - 28) strip.scrollLeft += 14;
      const dx = ev.clientX - x0 + strip.scrollLeft - scroll0;
      strip.classList.add("sorting");
      all[from].classList.add("dragging");
      to = from;
      all.forEach((el, i) => {
        const middle = boxes[i].left + boxes[i].width / 2;
        const shift = i === from ? dx : i > from && boxes[from].right + dx > middle ? -step : i < from && boxes[from].left + dx < middle ? step : 0;
        if (i !== from && shift) to += shift < 0 ? 1 : -1;
        el.style.transform = shift ? `translateX(${shift}px)` : "";
      });
    };
    const onUp = (ev: Event) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey, true);
      strip.classList.remove("sorting");
      all[from].classList.remove("dragging");
      for (const el of all) el.style.transform = "";
      if (to < 0) return;
      // The click that ends a drag must not also select the tab under the pointer.
      const swallow = (c: Event) => c.stopPropagation();
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, true));
      if (ev.type === "pointerup") shiftPage(tabsOf[from].i, to - from);
    };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape") onUp(ev); };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey, true);
  };

  document.title = t("editor.dashhub_editor");
  if (!d) return <Boot text={t("editor.loading_your_setup")} />;
  if (dialog.value === "automations") return <AutomationStudio onClose={() => (dialog.value = null)} />;
  const page = currentPage()!;
  const setup = surface.value === "streamdeck" && !page.target;
  const widget = setup ? undefined : findWidget(d, selected.value);
  const status = { saved: t("editor.saved"), saving: t("editor.saving"), error: t("editor.not_saved") }[saving.value];
  const { left, right } = panels.value;
  const leftLabel = t(left ? "editor.hide_the_library" : "editor.show_the_library");
  const rightLabel = t(right ? "editor.hide_the_settings_panel" : "editor.show_the_settings_panel");

  return (
    <div class={`ed${left ? "" : " no-left"}${right ? "" : " no-right"}`} style={{
      ...(panelWidths.left && { "--left-width": `${panelWidths.left}px` }),
      ...(panelWidths.right && { "--right-width": `${panelWidths.right}px` }),
    }}>
      <header class="ed-top">
        <button type="button" class="btn ed-toggle" aria-pressed={left} aria-label={leftLabel} title={leftLabel} onClick={() => showPanel("left", !left)}>
          <Icon name="panel-left" size={18} />
        </button>
        <span class="brand"><Logo size={24} /><span>DashHub</span></span>
        {keysOn && <span class="segmented ed-surface" role="group" aria-label={t("streamdeck.surface")}>
          <button type="button" class={surface.value === "screens" ? "on" : ""} aria-pressed={surface.value === "screens"} title={t("streamdeck.screens")}
            onClick={() => { selected.value = null; openScreens(); }}><Icon name="monitor" size={16} /><span>{t("streamdeck.screens")}</span></button>
          <button type="button" class={surface.value === "streamdeck" ? "on" : ""} aria-pressed={surface.value === "streamdeck"} title={t("streamdeck.title")}
            onClick={() => { selected.value = null; openStreamDeck(); }}><Icon name="grid" size={16} /><span>{t("streamdeck.title")}</span></button>
        </span>}
        <nav class="pagetabs" ref={tabs} aria-label={t("editor.pages")} onScroll={fade} onWheel={(e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}>
          {tabsOf.map(({ p, i }, n) => (
            <button type="button" key={p.id} aria-current={i === pageIndex.value ? "page" : undefined}
              class={`pagetab${i === pageIndex.value ? " on" : ""}`}
              onPointerDown={(e) => grab(e, n)} onClick={() => { pageIndex.value = i; selected.value = null; }}
              onContextMenu={(e) => {
                e.preventDefault();
                pageIndex.value = i;
                selected.value = null;
                const r = e.currentTarget.getBoundingClientRect();
                menu.value = { x: e.clientX || r.left, y: e.clientY || r.bottom, page: i };
              }}>
              <Icon name={p.icon} size={16} /><span>{p.name}</span>
            </button>
          ))}
        </nav>
        <button type="button" class="pagetab add" aria-label={t("editor.new_page")} title={t("editor.new_page")} disabled={setup} onClick={() => addPage()}><Icon name="plus" size={16} /></button>
        <button type="button" class="mini" disabled={!steps.value.undo} aria-label={t("editor.undo")} title={t("editor.undo_ctrl_z")} onClick={undo}><Icon name="undo" size={16} /></button>
        <button type="button" class="mini" disabled={!steps.value.redo} aria-label={t("editor.redo")} title={t("editor.redo_ctrl_y")} onClick={redo}><Icon name="redo" size={16} /></button>
        {saving.value === "error"
          ? <button type="button" class="save error" title={t("editor.retry")} onClick={saveNow}><span class="save-dot" />{status} · {t("editor.retry")}</button>
          : <span class={`save ${saving.value}`}><span class="save-dot" />{status}</span>}
        {surface.value === "screens" && <button type="button" class="btn" aria-label={t("editor.catalogue_open")} title={t("editor.catalogue_open")} onClick={() => setCatalogueOpen(true)}><Icon name="sparkle" size={16} /></button>}
        {catalogueOpen && <PagesFromCatalogue onClose={() => setCatalogueOpen(false)} />}
        <button type="button" class="btn" title={t("profiles.profiles")} onClick={() => openDialog("profiles")}><Icon name="layers" size={16} /><span>{t("profiles.profiles")}</span></button>
        <button type="button" class="btn" title={t("automate.studio_title")} onClick={() => openDialog("automations")}><Icon name="bolt" size={16} /><span>{t("automate.studio_title")}</span></button>
        <button type="button" class="btn" title={t("editor.extensions")} onClick={() => openDialog("plugins")}><Icon name="puzzle" size={16} /><span>{t("editor.extensions")}</span></button>
        <button type="button" class="btn" title={t("editor.settings")} onClick={() => openDialog("settings")}><Icon name="settings" size={16} /><span>{t("editor.settings")}</span></button>
        <button type="button" class="btn" disabled={saving.value === "saving"} onClick={() => { location.href = "/"; }}
          aria-label={t("setup.open_dashboard")} title={t("setup.open_dashboard")}>
          <Icon name="monitor" size={16} />
        </button>
        <button type="button" class="btn ed-toggle" aria-pressed={right} aria-label={rightLabel} title={rightLabel} onClick={() => showPanel("right", !right)}>
          <Icon name="panel-right" size={18} />
        </button>
      </header>

      <Library />
      {left && <PanelResize side="left" onResize={resizePanel} />}
      {setup ? <DeckSetup /> : <Stage page={page} />}

      <aside class="ed-right" aria-label={t("editor.selection_settings")}>
        {setup ? <p class="empty">{t("streamdeck.setup_first")}</p> : isDial(widget) ? <DialPanel key={widget!.id} w={widget!} /> : widget ? <WidgetPanel key={widget.id} page={page} w={widget} /> : <PagePanel page={page} />}
      </aside>
      {right && <PanelResize side="right" onResize={resizePanel} />}

      {dialog.value === "plugins" && (
        <Extensions install={install} onClose={() => { dialog.value = null; setInstall(undefined); }} />
      )}
      {dialog.value === "profiles" && <Profiles onClose={() => (dialog.value = null)} />}
      {dialog.value === "settings" && <Settings onClose={() => (dialog.value = null)} />}
      {!dialog.value && !install && <ExtensionUpdates />}
      {!dialog.value && !install && <WhatsNew />}
      {!dialog.value && <AccessAsks />}
      {menu.value && <TileMenu at={menu.value} />}
      <Toast />
    </div>
  );
}
