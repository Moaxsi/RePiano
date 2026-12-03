import { Children, isValidElement } from "react";

function textContent(children) {
  return Children.toArray(children).map((child) =>
    isValidElement(child) ? textContent(child.props.children) : String(child),
  ).join("");
}

export function collectOptions(children) {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement(child)) return [];
    if (child.type !== "option") return collectOptions(child.props.children);
    const label = textContent(child.props.children);
    return [{ value: String(child.props.value ?? label), label, disabled: child.props.disabled,
      number: child.props["data-search-number"] }];
  });
}

export function filterOptions(options, query) {
  const term = query.trim().toLocaleLowerCase();
  if (/^\d+$/.test(term)) {
    const exact = options.filter((option) => option.number != null && Number(option.number) === Number(term));
    if (exact.length) return exact;
  }
  return options.filter((option) => option.label.toLocaleLowerCase().includes(term));
}
