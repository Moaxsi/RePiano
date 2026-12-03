import { Children, cloneElement, isValidElement } from "react";

export default function RevealWords({ children }) {
  let index = 0;
  const split = (nodes) => Children.map(nodes, (node) => {
    if (typeof node === "string" || typeof node === "number") {
      return String(node).split(/(\s+)/).map((word, i) => /\S/.test(word)
        ? <span className="word-mask" key={i}><span className="word-rise" style={{ animationDelay: `${Math.min(index++, 16) * 45}ms` }}>{word}</span></span>
        : word);
    }
    return isValidElement(node) && node.props.children ? cloneElement(node, {}, split(node.props.children)) : node;
  });
  return <span className="reveal-words">{split(children)}</span>;
}
