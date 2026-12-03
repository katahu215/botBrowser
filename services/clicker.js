const CONFIG = {
  lastMousePosition: { x: 100, y: 100 },
  debugOverlay: false, // Включить/выключить визуализацию на Canvas
};

const clickQueues = new WeakMap();

const sleep = (mean, stdDev = 15) =>
  new Promise((resolve) => {
    const u1 = Math.max(1e-9, Math.random());
    const u2 = Math.random();
    const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    const delay = Math.max(10, Math.round(z0 * stdDev + mean));
    setTimeout(resolve, delay);
  });

function buildTrajectory(startX, startY, targetX, targetY) {
  const points = [];
  const dx = targetX - startX;
  const dy = targetY - startY;
  const length = Math.hypot(dx, dy);

  if (length < 4) {
    points.push({ x: targetX, y: targetY, delay: 12 });
    return points;
  }

  const usePresetB = Math.random() < 0.5;
  const totalSteps = usePresetB ? Math.max(10, Math.floor(length / 16)) : Math.max(12, Math.floor(length / 15));

  const nx = -dy / length;
  const ny = dx / length;
  const curveIntensity = usePresetB ? (Math.random() > 0.5 ? 1 : -1) * Math.min(length * 0.4, 75) : (Math.random() - 0.5) * Math.min(length * 0.3, 60);

  for (let i = 1; i <= totalSteps; i++) {
    const progress = i / totalSteps;
    const t = usePresetB ? Math.pow(progress, 1.5) : progress < 0.5 ? 2 * progress * progress : -1 + (4 - 2 * progress) * progress;

    const baseX = startX + dx * t;
    const baseY = startY + dy * t;
    const arc = Math.sin(progress * Math.PI) * curveIntensity;
    const jitter = usePresetB ? 5 : 3;
    const noiseX = i === totalSteps ? 0 : (Math.random() - 0.5) * jitter;
    const noiseY = i === totalSteps ? 0 : (Math.random() - 0.5) * jitter;

    points.push({
      x: Math.round(baseX + nx * arc + noiseX),
      y: Math.round(baseY + ny * arc + noiseY),
      delay: usePresetB ? Math.round(14 + Math.random() * 24) : Math.round(10 + Math.random() * 18),
    });
  }

  // Гарантируем точное прибытие в финальную точку
  points[points.length - 1].x = targetX;
  points[points.length - 1].y = targetY;

  return points;
}

/**
 * Скрипт, выполняемый на стороне страницы для подготовки элемента,
 * пробития перекрытий (Light + Shadow DOM) и отрисовки Canvas.
 */
function buildPrepareScript(selector, index, attempt, debugEnabled) {
  return `(async () => {
    const debugCanvasId = '__clicker_debug_canvas';

    // 1. Рекурсивный поиск по обычному DOM и всем ShadowRoot
    const querySelectorAllDeep = (sel, root = document, acc = []) => {
      try {
        const found = root.querySelectorAll(sel);
        for (let i = 0; i < found.length; i++) acc.push(found[i]);
      } catch (e) {}

      const all = root.querySelectorAll('*');
      for (let i = 0; i < all.length; i++) {
        if (all[i].shadowRoot) {
          querySelectorAllDeep(sel, all[i].shadowRoot, acc);
        }
      }
      return acc;
    };

    const matches = querySelectorAllDeep(${JSON.stringify(selector)});
    const el = matches[${index}];
    if (!el || !el.isConnected) return null;

    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });

    await Promise.race([
      new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))),
      new Promise((_, rej) => setTimeout(() => rej(new Error('RAF timeout')), 800))
    ]).catch(() => {});

    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;

    const padX = Math.min(r.width * 0.28, 18);
    const padY = Math.min(r.height * 0.28, 18);
    const targetX = Math.round(r.left + padX + Math.random() * Math.max(1, r.width - 2 * padX));
    const targetY = Math.round(r.top + padY + Math.random() * Math.max(1, r.height - 2 * padY));

    // 2. Поиск самого глубокого элемента в точке с учётом Shadow DOM
    const deepElementFromPoint = (x, y) => {
      let current = document.elementFromPoint(x, y);
      while (current && current.shadowRoot) {
        const inner = current.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === current) break;
        current = inner;
      }
      return current;
    };

    // Проверка: принадлежит ли узел целевому элементу (включая выход из ShadowRoot через host)
    const isTargetOrDescendant = (node, target) => {
      let curr = node;
      while (curr) {
        if (curr === target) return true;
        if (curr.parentNode) {
          curr = curr.parentNode;
        } else if (curr.host) {
          curr = curr.host;
        } else {
          break;
        }
      }
      return false;
    };

    // 3. Точечное пробитие перекрытий (как в Light DOM, так и внутри Shadow DOM)
    const modifiedElements = [];
    const shadowOverlaySelectors = ['.modal-dialog', '.Modal', '.backdrop', '.Drops'];

    const disableShadowOverlays = (root = document) => {
      const all = root.querySelectorAll('*');
      for (let i = 0; i < all.length; i++) {
        const host = all[i];
        if (!host.shadowRoot) continue;
        for (let s = 0; s < shadowOverlaySelectors.length; s++) {
          const overlays = host.shadowRoot.querySelectorAll(shadowOverlaySelectors[s]);
          for (let j = 0; j < overlays.length; j++) {
            const ov = overlays[j];
            if (ov !== el && !isTargetOrDescendant(el, ov) && ov.style.pointerEvents !== 'none') {
              modifiedElements.push({ el: ov, prev: ov.style.pointerEvents });
              ov.style.pointerEvents = 'none';
            }
          }
        }
        disableShadowOverlays(host.shadowRoot);
      }
    };
    disableShadowOverlays(document);

    let guard = 0;
    let blocker = deepElementFromPoint(targetX, targetY);
    while (
      blocker &&
      guard++ < 25 &&
      !isTargetOrDescendant(blocker, el) &&
      blocker !== document.body &&
      blocker !== document.documentElement &&
      blocker.id !== debugCanvasId
    ) {
      modifiedElements.push({ el: blocker, prev: blocker.style.pointerEvents });
      blocker.style.pointerEvents = 'none';
      blocker = deepElementFromPoint(targetX, targetY);
    }

    const restore = () => {
      for (let i = modifiedElements.length - 1; i >= 0; i--) {
        const item = modifiedElements[i];
        try {
          item.el.style.pointerEvents = item.prev;
        } catch (e) {}
      }
    };

    // 4. Отладочный Canvas
    const debugEnabled = ${Boolean(debugEnabled)};
    let debug = null;

    if (debugEnabled) {
      let canvas = document.getElementById(debugCanvasId);
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.id = debugCanvasId;
        Object.assign(canvas.style, {
          position: 'fixed',
          inset: '0',
          width: '100vw',
          height: '100vh',
          pointerEvents: 'none',
          zIndex: '2147483647'
        });
        document.documentElement.appendChild(canvas);
      }

      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      // Зелёная рамка цели
      ctx.strokeStyle = '#00ff66';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(r.left, r.top, r.width, r.height);
      ctx.setLineDash([]);

      // Красная мишень (расчётная точка клика)
      const drawTarget = (tx, ty) => {
        ctx.strokeStyle = '#ff2a2a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(tx, ty, 7, 0, Math.PI * 2);
        ctx.moveTo(tx - 12, ty);
        ctx.lineTo(tx + 12, ty);
        ctx.moveTo(tx, ty - 12);
        ctx.lineTo(tx, ty + 12);
        ctx.stroke();
      };
      drawTarget(targetX, targetY);

      debug = {
        ctx,
        drawTarget,
        actualDown: null,
        hitTag: 'none',
        renderHud: (status, ok) => {
          ctx.fillStyle = 'rgba(12, 14, 18, 0.85)';
          ctx.fillRect(10, 10, 440, 82);
          ctx.strokeStyle = ok ? 'rgba(0,255,102,0.4)' : 'rgba(255,85,85,0.5)';
          ctx.lineWidth = 1;
          ctx.strokeRect(10, 10, 440, 82);

          ctx.font = '12px monospace';
          ctx.fillStyle = ok ? '#00ff66' : '#ff5555';
          ctx.fillText('STATUS: ' + status + ' | Attempt: ' + ${attempt}, 18, 28);

          ctx.fillStyle = '#ffffff';
          ctx.fillText('TARGET: (' + window.__activeClickSession.targetX + ', ' + window.__activeClickSession.targetY + ') | DPR: ' + dpr, 18, 46);

          const actualText = debug.actualDown
            ? '(' + debug.actualDown.x + ', ' + debug.actualDown.y + ') -> ' + debug.hitTag
            : 'waiting for mousedown...';
          ctx.fillText('ACTUAL: ' + actualText, 18, 64);

          ctx.fillStyle = '#9aa4b2';
          ctx.fillText('QUERY : ' + ${JSON.stringify(selector)} + ' [' + ${index} + '] (bypassed: ' + modifiedElements.length + ')', 18, 82);
        }
      };
    }

    // 5. Capture-перехват реального mousedown и click (устойчив к stopPropagation и Shadow DOM)
    let clicked = false;
    let resolveClick = null;
    const clickPromise = new Promise((res) => { resolveClick = res; });

    const onMouseDownCapture = (e) => {
      if (!debug) return;
      debug.actualDown = { x: Math.round(e.clientX), y: Math.round(e.clientY) };
      const realHit = deepElementFromPoint(e.clientX, e.clientY);
      debug.hitTag = realHit
        ? realHit.tagName.toLowerCase() +
          (realHit.id ? '#' + realHit.id : '') +
          (typeof realHit.className === 'string' && realHit.className.trim()
            ? '.' + realHit.className.trim().split(/\\s+/)[0]
            : '')
        : 'null';

      const { ctx } = debug;
      ctx.fillStyle = 'rgba(0, 170, 255, 0.9)';
      ctx.beginPath();
      ctx.arc(e.clientX, e.clientY, 5, 0, Math.PI * 2);
      ctx.fill();
    };

    const onClickCapture = (e) => {
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      const hitTarget = path.includes(el) || isTargetOrDescendant(e.target, el);
      if (hitTarget && !clicked) {
        clicked = true;
        cleanupListeners();
        if (debug) debug.renderHud('CLICKED OK', true);
        resolveClick(true);
      }
    };

    const cleanupListeners = () => {
      document.removeEventListener('mousedown', onMouseDownCapture, true);
      document.removeEventListener('click', onClickCapture, true);
    };

    document.addEventListener('mousedown', onMouseDownCapture, true);
    document.addEventListener('click', onClickCapture, true);

    // Если предыдущая сессия вдруг не закрылась — чистим её
    if (window.__activeClickSession) {
      try { window.__activeClickSession.cleanup(); } catch (e) {}
    }

    window.__activeClickSession = {
      el,
      targetX,
      targetY,
      debug,
      deepElementFromPoint,
      isTargetOrDescendant,
      clickPromise,
      cleanup: () => {
        cleanupListeners();
        restore();
      }
    };

    if (debug) debug.renderHud('MOVING...', true);

    return { targetX, targetY };
  })()`;
}

async function _clickerInternal(event, selector, index = 0, maxRetries = 10) {
  const webContents = event.sender;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // Шаг 1: Ищем элемент, пробиваем перекрытия, готовим трекинг и Canvas
      const prep = await webContents.executeJavaScript(buildPrepareScript(selector, index, attempt, CONFIG.debugOverlay));

      if (!prep) {
        await sleep(200, 120);
        continue;
      }

      let { targetX, targetY } = prep;
      const startPos = { ...CONFIG.lastMousePosition };
      const pathPoints = buildTrajectory(startPos.x, startPos.y, targetX, targetY);

      // Отрисовка траектории на Canvas одним вызовом
      if (CONFIG.debugOverlay) {
        await webContents
          .executeJavaScript(
            `(() => {
              const s = window.__activeClickSession;
              if (!s || !s.debug) return;
              const { ctx } = s.debug;
              const pts = ${JSON.stringify(pathPoints)};
              const start = ${JSON.stringify(startPos)};

              ctx.strokeStyle = 'rgba(255, 215, 0, 0.85)';
              ctx.lineWidth = 1.5;
              ctx.beginPath();
              ctx.moveTo(start.x, start.y);
              for (let i = 0; i < pts.length; i++) {
                ctx.lineTo(pts[i].x, pts[i].y);
              }
              ctx.stroke();

              ctx.fillStyle = '#ffd700';
              for (let i = 0; i < pts.length; i++) {
                ctx.fillRect(pts[i].x - 1.5, pts[i].y - 1.5, 3, 3);
              }
            })()`,
          )
          .catch(() => {});
      }

      // Шаг 2: Ведём курсор по траектории
      for (let i = 0; i < pathPoints.length; i++) {
        const pt = pathPoints[i];
        webContents.sendInputEvent({ type: "mouseMove", x: pt.x, y: pt.y });
        await sleep(pt.delay, 10);
      }

      // Шаг 3: Актуализируем координаты прямо перед нажатием (на случай если элемент сдвинулся)
      const recheck = await webContents.executeJavaScript(`(() => {
        const s = window.__activeClickSession;
        if (!s || !s.el || !s.el.isConnected) return null;
        const r = s.el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return null;

        // Если прежняя точка вышла за границы элемента — пересчитываем центр
        const inside =
          s.targetX >= r.left + 2 &&
          s.targetX <= r.right - 2 &&
          s.targetY >= r.top + 2 &&
          s.targetY <= r.bottom - 2;

        if (!inside) {
          s.targetX = Math.round(r.left + r.width * 0.5);
          s.targetY = Math.round(r.top + r.height * 0.5);
          if (s.debug) {
            s.debug.drawTarget(s.targetX, s.targetY);
          }
        }
        return { targetX: s.targetX, targetY: s.targetY, shifted: !inside };
      })()`);

      if (!recheck) {
        await webContents.executeJavaScript(`window.__activeClickSession?.cleanup(); delete window.__activeClickSession;`).catch(() => {});
        await sleep(150, 80);
        continue;
      }

      if (recheck.shifted) {
        targetX = recheck.targetX;
        targetY = recheck.targetY;
        webContents.sendInputEvent({ type: "mouseMove", x: targetX, y: targetY });
        await sleep(25, 10);
      }

      CONFIG.lastMousePosition = { x: targetX, y: targetY };

      // Шаг 4: Клик (mouseDown -> пауза -> mouseUp)
      webContents.sendInputEvent({
        type: "mouseDown",
        x: targetX,
        y: targetY,
        button: "left",
        clickCount: 1,
      });
      await sleep(55, 25);

      webContents.sendInputEvent({
        type: "mouseUp",
        x: targetX,
        y: targetY,
        button: "left",
        clickCount: 1,
      });

      // Шаг 5: Подтверждение клика и гарантированный откат pointer-events
      const isClicked = await webContents
        .executeJavaScript(
          `(async () => {
            const s = window.__activeClickSession;
            if (!s) return false;
            try {
              const ok = await Promise.race([
                s.clickPromise,
                new Promise(r => setTimeout(() => r(false), 1200))
              ]);
              if (!ok && s.debug) {
                s.debug.renderHud('MISSED / TIMEOUT', false);
              }
              return ok;
            } finally {
              s.cleanup();
              delete window.__activeClickSession;
            }
          })()`,
        )
        .catch(() => false);

      if (isClicked) {
        return true;
      }

      await sleep(180, 100);
    } catch (err) {
      console.error(`[clicker] Ошибка в попытке ${attempt}:`, err);
      await webContents
        .executeJavaScript(
          `if (window.__activeClickSession) {
            try { window.__activeClickSession.cleanup(); } catch (e) {}
            delete window.__activeClickSession;
          }`,
        )
        .catch(() => {});

      if (attempt === maxRetries) return false;
      await sleep(200, 120);
    }
  }

  return false;
}

module.exports.clicker = (event, selector, index = 0, maxRetries = 10) => {
  const webContents = event.sender;
  const currentQueue = clickQueues.get(webContents) || Promise.resolve();

  const nextTask = currentQueue.catch(() => {}).then(() => _clickerInternal(event, selector, index, maxRetries));

  clickQueues.set(webContents, nextTask);
  return nextTask;
};
