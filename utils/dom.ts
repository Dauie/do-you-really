export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

export function revealFocus(target: HTMLElement, anchor = target, block: ScrollLogicalPosition = 'start'): void {
  anchor.scrollIntoView({ block, inline: 'nearest', behavior: 'instant' });
  target.focus({ preventScroll: true });
  if (target !== anchor) target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}

// Use only SVGs bundled with the extension.
export function bundledSvg(source: string): SVGSVGElement {
  const { documentElement: svg } = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (svg.localName !== 'svg' || svg.namespaceURI !== 'http://www.w3.org/2000/svg') {
    throw new Error('Invalid bundled SVG');
  }
  return document.importNode(svg, true) as unknown as SVGSVGElement;
}
