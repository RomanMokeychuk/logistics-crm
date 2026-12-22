/* Картки (перевізник, запит, лід) на телефоні: згори закріплено лише «назва + ✕», кнопки дій — окремим рядом під нею.
 * Переносимо тільки два сталі елементи (заголовок і хрестик), тож кнопки, які додають інші скрипти, працюють як раніше. */
(() => {
    const mq = matchMedia("(max-width: 700px)");
    const apply = () => document.querySelectorAll(".modal > .carrier-card-topbar").forEach((bar) => {
        const acts = bar.querySelector(".carrier-card-actions");
        let head = bar.previousElementSibling;
        if (!head?.classList.contains("mk-card-head")) head = null;
        if (mq.matches && !head) {
            const h = bar.querySelector("h2"), x = bar.querySelector(".close-btn");
            if (!h || !x || !acts) return;
            head = document.createElement("div");
            head.className = "mk-card-head";
            head.append(h, x);
            bar.before(head);
        } else if (!mq.matches && head) {
            bar.prepend(head.querySelector("h2"));
            acts.append(head.querySelector(".close-btn"));
            head.remove();
        }
    });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply); else apply();
    mq.addEventListener?.("change", apply);
})();
