import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { collectOptions, filterOptions } from "./select-options.js";
import "./select.css";

export default function Select({ children, value, onChange, searchable = false, disabled, id, name, className = "", ...props }) {
  const uid = useId();
  const trigger = useRef(null), menu = useRef(null), search = useRef(null), typeahead = useRef({ text: "", time: 0 });
  const [open, setOpen] = useState(false), [query, setQuery] = useState(""), [active, setActive] = useState(0), [position, setPosition] = useState(null);
  const options = useMemo(() => collectOptions(children), [children]);
  const selected = options.find((option) => option.value === String(value ?? ""));
  const filtered = filterOptions(options, query);
  const enabled = filtered.map((option, index) => !option.disabled ? index : -1).filter((index) => index >= 0);
  const listId = `${uid}-options`;
  const close = (restore = false) => { setOpen(false); if (restore) trigger.current?.focus({ preventScroll: true }); };
  const choose = (option) => {
    if (option.disabled) return;
    onChange?.({ target: { value: option.value, name } });
    close(true);
  };
  const show = () => {
    if (disabled || trigger.current?.matches(":disabled")) return;
    setQuery("");
    const index = options.findIndex((option) => option.value === String(value ?? "") && !option.disabled);
    setActive(index >= 0 ? index : options.findIndex((option) => !option.disabled));
    setOpen(true);
  };
  useLayoutEffect(() => {
    if (!open) return;
    menu.current.showPopover();
    const measure = () => {
      const rect = trigger.current.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 12, above = rect.top - 12;
      const up = below < 260 && above > below;
      const height = Math.min(320, Math.max(80, up ? above : below));
      const width = Math.min(window.innerWidth - 24, Math.max(rect.width, searchable ? 280 : 180));
      setPosition({ left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)), width,
        maxHeight: height, ...(up ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }) });
    };
    measure();
    window.addEventListener("resize", measure);
    const scroll = (event) => { if (!menu.current?.contains(event.target)) measure(); };
    window.addEventListener("scroll", scroll, true);
    const outside = (event) => { if (!menu.current?.contains(event.target) && !trigger.current?.contains(event.target)) close(); };
    document.addEventListener("pointerdown", outside);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", scroll, true); document.removeEventListener("pointerdown", outside); };
  }, [open, searchable]);
  useEffect(() => { if (open && searchable) search.current?.focus({ preventScroll: true }); }, [open, searchable]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  useEffect(() => { if (open) document.getElementById(`${uid}-option-${active}`)?.scrollIntoView({ block: "nearest" }); }, [active, open, uid]);
  const keyboard = (event) => {
    if (event.key === "Tab") { close(); return; }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); return; }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      if (!open) { show(); return; }
      const index = enabled.indexOf(active);
      setActive(event.key === "Home" ? enabled[0] : event.key === "End" ? enabled.at(-1) : enabled[(index + (event.key === "ArrowDown" ? 1 : -1) + enabled.length) % enabled.length]);
    } else if (event.key === "Enter" || (event.key === " " && event.target !== search.current)) {
      event.preventDefault();
      if (!open) show(); else if (filtered[active]) choose(filtered[active]);
    } else if (searchable && event.target === trigger.current && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (!open) show();
      setQuery(event.key);
      setActive(0);
    } else if (!searchable && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const now = Date.now();
      typeahead.current.text = now - typeahead.current.time > 700 ? event.key : typeahead.current.text + event.key;
      typeahead.current.time = now;
      if (!open) show();
      const index = options.findIndex((option) => !option.disabled && option.label.toLocaleLowerCase().startsWith(typeahead.current.text.toLocaleLowerCase()));
      if (index >= 0) setActive(index);
    }
  };
  const label = props["aria-label"] || trigger.current?.labels?.[0]?.textContent?.trim() || "Opciones";
  return <>
    <button {...props} id={id} ref={trigger} type="button" role="combobox" disabled={disabled}
      className={`repiano-select ${className}`} aria-expanded={open} aria-controls={open ? listId : undefined}
      aria-haspopup="listbox" aria-activedescendant={open && !searchable && active >= 0 ? `${uid}-option-${active}` : undefined}
      onClick={() => open ? close() : show()} onKeyDown={keyboard} onBlur={(event) => { if (!menu.current?.contains(event.relatedTarget)) close(); }}>
      <span className="select-value">{selected?.label || "Seleccionar"}</span>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
    {name && <input type="hidden" name={name} value={value ?? ""} disabled={disabled} />}
    {open && createPortal(<div ref={menu} popover="manual" className="repiano-select-menu" data-select-menu style={position || { visibility: "hidden" }}
      onKeyDown={keyboard} onClick={(event) => event.stopPropagation()}>
      {searchable && <div className="select-search"><input ref={search} aria-label={`Buscar: ${label}`} role="combobox" aria-expanded="true" aria-controls={listId}
        aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${uid}-option-${active}` : undefined}
        placeholder="Buscar por número o nombre…" value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }}
        onBlur={(event) => { if (!menu.current?.contains(event.relatedTarget) && event.relatedTarget !== trigger.current) close(); }} /></div>}
      <div id={listId} role="listbox" aria-label={label} className="select-options">
        {filtered.map((option, index) => <div id={`${uid}-option-${index}`} key={option.value} role="option"
          aria-selected={option.value === String(value ?? "")} aria-disabled={!!option.disabled}
          className={`select-option${index === active ? " is-active" : ""}`} onPointerMove={() => !option.disabled && setActive(index)}
          onPointerDown={(event) => event.preventDefault()} onClick={() => choose(option)}>
          <span>{option.label}</span><span className="select-check" aria-hidden="true">{option.value === String(value ?? "") ? "✓" : ""}</span>
        </div>)}
        {!filtered.length && <p className="select-empty" role="status">Sin coincidencias</p>}
      </div>
    </div>, trigger.current?.closest('dialog, [popover]') || document.body)}
  </>;
}
