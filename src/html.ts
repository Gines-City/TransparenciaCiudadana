// Reading the portal's pages: parse5 (the parser browsers' rules are written for) and the one kind
// of search this site needs, "a b c" (each one anywhere inside the one before). Nothing here calls
// itself, and a search visits each node once, so a page nested thousands of levels deep neither
// overflows the stack nor blocks the run.

import { parse, type DefaultTreeAdapterTypes as T } from "parse5";

export type Elemento = T.Element;
type Paso = string | ((el: Elemento) => boolean);

export const leerHtml = (html: string): T.Document => parse(html);

export const atributo = (el: Elemento | undefined, name: string): string | undefined => el?.attrs.find((a) => a.name === name)?.value;

// A step: "td" or "td.class_name", or a function.
function cumple(el: Elemento, paso: Paso): boolean {
  if (typeof paso === "function") return paso(el);
  const [tag, clase] = paso.split(".");
  return el.tagName === tag && (!clase || (atributo(el, "class") ?? "").split(/\s+/).includes(clase));
}

// The elements inside `root` that match the last step within the ones before it, in page order.
export function buscar(root: T.ParentNode, ...pasos: Paso[]): Elemento[] {
  const found: Elemento[] = [];
  const last = pasos.length - 1;
  // With each node, how many of the first steps its ancestors already meet.
  const stack: [T.ChildNode, number][] = [];
  const push = (node: T.ParentNode, met: number) => {
    for (let i = node.childNodes.length - 1; i >= 0; i -= 1) stack.push([node.childNodes[i], met]);
  };
  push(root, 0);
  for (let next = stack.pop(); next; next = stack.pop()) {
    const [node, met] = next;
    if (!("tagName" in node)) continue;
    if (met === last && cumple(node, pasos[last])) found.push(node);
    push(node, met < last && cumple(node, pasos[met]) ? met + 1 : met);
  }
  return found;
}

// All the text inside these elements, one after another.
export function texto(elements: (Elemento | undefined)[]): string {
  let out = "";
  const stack: T.ChildNode[] = elements.filter((el) => el !== undefined).reverse();
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (node.nodeName === "#text") out += (node as T.TextNode).value;
    else if ("childNodes" in node) for (let i = node.childNodes.length - 1; i >= 0; i -= 1) stack.push(node.childNodes[i]);
  }
  return out;
}
