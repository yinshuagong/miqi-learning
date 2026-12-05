(function () {
  'use strict';

  const LONG_PRESS_MS = 180;

  function initSortableList({ container, itemSelector, handleSelector, onReorder }) {
    let saving = false;
    let activePress = null;

    const getItems = () => [...container.querySelectorAll(itemSelector)].filter((item) => item.parentElement === container);
    const getItemId = (item) => item.dataset.taskId || item.dataset.habitId;

    function restoreNodes(nodes) {
      nodes.forEach((node) => container.appendChild(node));
    }

    async function persistOrder(originalNodes) {
      if (saving) return;
      const ids = getItems().map(getItemId).filter(Boolean);
      saving = true;
      container.classList.add('is-saving');
      try {
        await onReorder(ids);
      } catch (error) {
        restoreNodes(originalNodes);
      } finally {
        saving = false;
        container.classList.remove('is-saving');
      }
    }

    function clearPress(press) {
      clearTimeout(press.timer);
      cancelAnimationFrame(press.frame);
      press.item.classList.remove('sort-pressing');
    }

    function cancelPress(press) {
      if (!press || press.active) return;
      clearPress(press);
      if (activePress === press) activePress = null;
    }

    function startDrag(press) {
      press.active = true;
      const { item, rect } = press;
      const placeholder = document.createElement('div');
      placeholder.className = 'sort-placeholder';
      placeholder.style.height = `${rect.height}px`;
      placeholder.setAttribute('aria-hidden', 'true');
      item.parentNode.insertBefore(placeholder, item);
      document.body.appendChild(item);
      Object.assign(item.style, {
        position: 'fixed',
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        margin: '0',
        boxSizing: 'border-box',
        zIndex: '12000',
        pointerEvents: 'none',
      });
      item.classList.add('sort-dragging');
      container.classList.add('is-sorting');
      document.body.classList.add('sortable-active');
      press.placeholder = placeholder;

      const tick = () => {
        if (!press.active) return;
        const edge = 72;
        if (press.lastY < edge) window.scrollBy(0, -12);
        else if (press.lastY > window.innerHeight - edge) window.scrollBy(0, 12);
        press.frame = requestAnimationFrame(tick);
      };
      press.frame = requestAnimationFrame(tick);
    }

    function moveDrag(press, clientY) {
      press.lastY = clientY;
      press.item.style.top = `${clientY - press.offsetY}px`;
      const candidates = getItems();
      const target = candidates.find((candidate) => {
        const rect = candidate.getBoundingClientRect();
        return clientY < rect.top + rect.height / 2;
      });
      if (target) container.insertBefore(press.placeholder, target);
      else container.appendChild(press.placeholder);
    }

    async function finishPress(current, event, cancelled = false) {
      if (!current || event.pointerId !== current.pointerId) return;
      clearTimeout(current.timer);
      cancelAnimationFrame(current.frame);
      current.item.classList.remove('sort-pressing');

      if (!current.active) return;

      current.placeholder.replaceWith(current.item);
      current.item.removeAttribute('style');
      current.item.classList.remove('sort-dragging');
      container.classList.remove('is-sorting');
      document.body.classList.remove('sortable-active');

      const originalNodes = current.originalNodes;
      const originalIds = current.originalItems.map(getItemId).join(',');
      const nextIds = getItems().map(getItemId).join(',');
      if (!cancelled && originalIds !== nextIds) {
        await persistOrder(originalNodes);
      } else if (cancelled) {
        restoreNodes(originalNodes);
      }
    }

    function bindHandle(handle) {
      if (handle.dataset.sortBound === 'true') return;
      handle.dataset.sortBound = 'true';

      handle.addEventListener('contextmenu', (event) => event.preventDefault());
      handle.addEventListener('pointerdown', (event) => {
        if (saving || activePress || event.button !== 0) return;
        const item = handle.closest(itemSelector);
        if (!item) return;
        event.preventDefault();
        handle.focus({ preventScroll: true });
        const rect = item.getBoundingClientRect();
        activePress = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          lastY: event.clientY,
          offsetY: event.clientY - rect.top,
          item,
          rect,
          originalNodes: [...container.childNodes],
          originalItems: getItems(),
          active: false,
          timer: null,
          frame: null,
          placeholder: null,
        };
        handle.setPointerCapture(event.pointerId);
        item.classList.add('sort-pressing');
        activePress.timer = setTimeout(() => {
          if (activePress) startDrag(activePress);
        }, LONG_PRESS_MS);
      });

      handle.addEventListener('keydown', (event) => {
        if (saving || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        const item = handle.closest(itemSelector);
        if (!item) return;
        event.preventDefault();
        const sibling = event.key === 'ArrowUp' ? item.previousElementSibling : item.nextElementSibling;
        if (!sibling || !sibling.matches(itemSelector)) return;
        const originalNodes = [...container.childNodes];
        if (event.key === 'ArrowUp') container.insertBefore(item, sibling);
        else container.insertBefore(sibling, item);
        handle.focus({ preventScroll: true });
        void persistOrder(originalNodes);
      });
    }

    window.addEventListener('pointermove', (event) => {
      const press = activePress;
      if (!press || event.pointerId !== press.pointerId) return;
      if (!press.active) {
        if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) > 8) cancelPress(press);
        return;
      }
      event.preventDefault();
      moveDrag(press, event.clientY);
    });

    window.addEventListener('pointerup', (event) => {
      const current = activePress;
      activePress = null;
      void finishPress(current, event).catch(() => {});
    });

    window.addEventListener('pointercancel', (event) => {
      const current = activePress;
      activePress = null;
      void finishPress(current, event, true).catch(() => {});
    });

    function refresh() {
      container.querySelectorAll(handleSelector).forEach(bindHandle);
    }

    refresh();
    return { refresh };
  }

  window.SortableList = { init: initSortableList };
})();
