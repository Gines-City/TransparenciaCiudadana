// Shared by every page: the "back to top" button appears once a long page has been scrolled.
const toTop = document.querySelector(".to-top");
if (toTop) {
  let shown = false;
  const update = () => {
    const show = window.scrollY > window.innerHeight * 1.5;
    if (show !== shown) toTop.classList.toggle("is-visible", (shown = show));
  };
  window.addEventListener("scroll", update, { passive: true });
  update();
}
