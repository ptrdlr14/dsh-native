/** Inspect the live application, without creating a second kernel or clearing the page. */
export function installInspector(root: HTMLElement) {
  const snapshot = () =>
    Array.from(root.querySelectorAll<HTMLElement>('[data-node-id]'), (el) => {
      const { left, top, width, height } = el.getBoundingClientRect()
      return {
        id: el.dataset.nodeId,
        parent: el.parentElement?.dataset.nodeId,
        width,
        height,
        visible:
          width > 0 &&
          height > 0 &&
          el.contains(document.elementFromPoint(left + width / 2, top + height / 2)),
      }
    })
  Object.assign(window, { __CORDIS_UI__: { snapshot } })
}
