export const normalizeSearch = (value) =>
  (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export default function SearchField({ label, value, onChange }) {
  return <label className="search">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" />
    </svg>
    <span className="sr-only">{label}</span>
    <input type="search" value={value} placeholder={label} onChange={event => onChange(event.target.value)} />
  </label>;
}
