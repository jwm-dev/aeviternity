const $ = (id) => document.getElementById(id),
  art = $('universe'),
  canvas = art.getContext('2d');
const local = location.protocol === 'file:',
  MAX = 14.4,
  coord = (p) => (p <= 12 ? p : 12 + (p - 12) / 2.4);
const network = { nodes: createGarden(814).nodes, frames: [createGarden(814).frame()], arrivals: [] };
let position = 0,
  moment = 0,
  playing = true,
  speed = 1,
  last = 0,
  seen = 0,
  shown,
  data,
  online = false,
  drag,
  selection = null;
function resize() {
  art.width = Math.round(innerWidth / 2);
  art.height = Math.round(innerHeight / 2);
  halfW = art.width / 2;
  halfH = art.height / 2;
  unit = Math.min(halfW / 284, halfH / 233);
}
window.addEventListener('resize', resize);
resize();
function showPanel(html) {
  $('panel').hidden = false;
  $('detail').innerHTML = html;
}
function closePanel() {
  selection = null;
  $('panel').hidden = true;
  pan = [0, 0];
}
$('close').onclick = closePanel;
function display() {
  shown = observation(coord(position));
  const { i, o, clock, stats } = shown;
  $('epoch').textContent =
    (i >= 11 ? 'Experiment' : i >= 6 ? 'Local model' : 'Cosmic history') + '  /  ' + o[1];
  $('date').textContent = clock;
  $('readings').innerHTML = stats.map(([k, v]) => '<span>' + k + '<b>' + v + '</b></span>').join('');
  $('seek').value = position;
  $('seek').style.setProperty('--at', (position / MAX) * 100 + '%');
  $('seek').setAttribute('aria-valuetext', clock);
  $('play').textContent = position === MAX ? '↺' : playing ? 'Ⅱ' : '▶';
  $('play').setAttribute(
    'aria-label',
    position === MAX ? 'Replay' : playing ? 'Pause camera' : 'Play camera',
  );
  $('edge').textContent = local ? 'Frontier ↗' : position === MAX ? 'At live edge' : 'Live ↗';
  $('hint').textContent = !$('panel').hidden
    ? ''
    : i === 8
      ? 'Select a grazer to inspect its family'
      : i >= 12
        ? 'Select a star to inspect its history'
        : position < 1
          ? 'Drag to pan  ·  Scroll to zoom  ·  Inspect for context'
          : '';
}
function setView(p) {
  closePanel();
  position = clamp(p, 0, data ? MAX : 10.99);
  zoom = 1;
  display();
}
function play() {
  if (position === MAX) {
    setView(0);
    playing = true;
  } else playing = !playing;
  display();
}
$('play').onclick = play;
$('speed').onclick = () => {
  speed = { 1: 2, 2: 5, 5: 10, 10: 0.5, 0.5: 1 }[speed];
  $('speed').textContent = speed + '×';
};
$('seek').oninput = (e) => {
  playing = false;
  setView(+e.target.value);
};
$('edge').onclick = () => {
  playing = false;
  setView(MAX);
};
$('plus').onclick = () => (zoom = Math.min(5, zoom * 1.23));
$('minus').onclick = () => (zoom = Math.max(0.6, zoom / 1.23));
$('center').onclick = () => {
  zoom = 1;
  pan = [0, 0];
};
art.onwheel = (e) => {
  e.preventDefault();
  zoom = clamp(zoom * Math.exp(-e.deltaY * 0.001), 0.6, 5);
};
document.onkeydown = (e) => {
  if ($('modal').open || e.target.matches('select,input')) return;
  if (e.key === 'Escape') closePanel();
  if (e.code === 'Space') {
    e.preventDefault();
    play();
  }
};
function popup(html) {
  $('sheet').innerHTML = html;
  $('modal').showModal();
  $('modal').scrollTop = 0;
}
$('dismiss').onclick = () => $('modal').close();
$('method').onclick = () => {
  popup('');
  notes();
};
$('inspect').onclick = () => {
  const o = shown.o;
  popup(
    '<div class="eyebrow">' +
      o[2] +
      '</div><h2>' +
      o[0] +
      '</h2><p>' +
      o[3] +
      '</p><h3>' +
      o[4] +
      '</h3><p>' +
      o[5] +
      '</p><p>' +
      o[6] +
      '</p><button id="sources">Model notes & sources</button>',
  );
  $('sources').onclick = () => {
    notes();
    $('modal').scrollTop = 0;
  };
};
function download() {
  const csv = [
    'year,active,in_flight,losses,failed_landings,biomass_years',
    ...network.frames.map((f) =>
      [f.k * DT, f.states.length, f.flights.length, f.lost, f.failures, f.kept].join(','),
    ),
  ].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'aeviternity.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function systems() {
  if (!data)
    return popup(
      '<h2>Waiting for a checkpoint</h2><p>Check Redis and the engine replicas. The observatory retries automatically.</p>',
    );
  const { living, control, replica, live } = data;
  popup(
    '<div class="eyebrow">Operations / ' +
      (local ? 'Local run' : 'Redis checkpoints') +
      '</div><h2>One sky, two outcomes</h2><p>The same starting neighborhood runs twice. Both send autonomous missions. Only the shared run accepts your signals. Compare living habitats at the indicated years.</p>' +
      [living, control]
        .map(
          (a, i) =>
            '<h3>' +
            (i ? 'Control' : 'Shared') +
            ' · ' +
            a.active +
            ' habitats</h3><code>' +
            number(a.tick * DT) +
            ' yr · ' +
            a.worker +
            '</code>',
        )
        .join('') +
      '<hr><p>Shared missions have made ' +
      number(live.frame.launches) +
      ' launches. ' +
      live.frame.failures +
      ' landings failed and ' +
      live.frame.lost +
      ' habitats died.</p><small>API · ' +
      replica +
      '</small><p>' +
      (local
        ? 'This file runs only while open. Use the deployed app for durable shared worlds.'
        : 'The last update came ' +
          Math.max(0, Math.round((Date.now() - living.updated) / 1000)) +
          ' seconds ago. Pausing the camera leaves both workers running.') +
      '</p><button id="csv">Export history</button> <button id="sources">Field guide</button>',
  );
  $('csv').onclick = download;
  $('sources').onclick = notes;
}
$('online').onclick = systems;
function paint() {
  take(moment, shown);
  if (selection && position === MAX) {
    const a = hover.find((h) => h.n?.i === selection.from),
      b = hover.find((h) => h.n?.i === selection.to);
    if (!a) return;
    pen.save();
    pen.translate(halfW + pan[0] * unit, halfH + pan[1] * unit);
    pen.scale(unit * zoom, unit * zoom);
    orbit(a.x, a.y, 12, 12, 0, 0, gold);
    if (b) {
      line(a.x, a.y, b.x, b.y, '#ffe29cab');
      orbit(b.x, b.y, 7, 7, 0, 0, milk);
      const p = (moment * 0.45) % 1;
      sunstar(lerp(a.x, b.x, p), lerp(a.y, b.y, p), 2, gold);
    }
    pen.restore();
  }
}
function loop(time) {
  const dt = last ? Math.min(0.15, (time - last) / 1000) : 0;
  last = time;
  moment += dt;
  if (playing && position < MAX) {
    position = Math.min(MAX, position + (dt * speed) / (position >= 7.8 && position < 10.8 ? 18 : 9));
    if (!data) position = Math.min(position, 10.99);
  }
  if (time - seen > 85) {
    display();
    seen = time;
  }
  paint();
  requestAnimationFrame(loop);
}
art.onpointerdown = (e) => {
  art.setPointerCapture(e.pointerId);
  drag = [e.clientX, e.clientY, ...pan];
  art.style.cursor = 'grabbing';
};
art.onpointermove = (e) => {
  if (drag)
    pan = [drag[2] + (e.clientX - drag[0]) / (2 * unit), drag[3] + (e.clientY - drag[1]) / (2 * unit)];
};
art.onpointercancel = () => {
  drag = null;
};
art.onpointerup = (e) => {
  if (!drag) return;
  const movement = Math.hypot(e.clientX - drag[0], e.clientY - drag[1]);
  drag = null;
  art.style.cursor = 'grab';
  if (movement > 5) return;
  const x = ((e.clientX / 2 - halfW) / unit - pan[0]) / zoom,
    y = ((e.clientY / 2 - halfH) / unit - pan[1]) / zoom;
  const hit = hover
    .map((a) => ({ ...a, d: Math.hypot(a.x - x, a.y - y) }))
    .sort((a, b) => a.d - b.d)[0];
  if (!hit || hit.d > Math.max(6, 10 / zoom)) {
    closePanel();
    return;
  }
  playing = false;
  display();
  selection = null;
  if (hit.a) {
    const a = hit.a;
    showPanel(
      '<div class="eyebrow">Grazer ' +
        a.id +
        '</div><h2>Family ' +
        a.root +
        '</h2><p>Generation ' +
        a.g +
        ' · ' +
        a.age / 2 +
        ' months<br>Insulation ' +
        number(a.coat * 100) +
        '% · Energy ' +
        a.e.toFixed(1) +
        '</p><small>' +
        shown.w.herd.filter((b) => b.root === a.root).length +
        ' living relatives including this grazer</small>',
    );
  } else {
    const n = hit.n,
      h = shown.g.states.find((a) => a.i === n.i),
      links = network.arrivals.filter((q) => q.i === n.i && q.step <= shown.f);
    showPanel(
      '<div class="eyebrow">' +
        (n.i ? 'Site ' + n.i : 'Origin') +
        '</div><h2>' +
        Math.hypot(n.x, n.y).toFixed(1) +
        ' light-years</h2><p>' +
        (h
          ? 'Living cover ' +
            number(h.m * 100) +
            '% · ' +
            number(h.age) +
            ' yr<br>' +
            number(h.reserve) +
            ' PJ in reserve'
          : n.site
            ? 'No active habitat'
            : 'Unsuitable site') +
        '</p><small>' +
        links.length +
        ' founding events</small><p>' +
        links
          .slice(-3)
          .map(
            (q) =>
              (q.origin < 0 ? 'Origin' : 'From site ' + q.origin) + ' · year ' + number(q.step * DT),
          )
          .join('<br>') +
        '</p>' +
        (h && position === MAX ? '<button id="fromHere">Plan a relay</button>' : ''),
    );
    if ($('fromHere')) $('fromHere').onclick = () => relay(n.i);
  }
};
function relay(preferred) {
  if (!data) return systems();
  playing = false;
  setView(MAX);
  if (innerWidth > 870) pan[0] = -68;
  const frame = data.live.frame;
  const free = (i) => !frame.flights.some((a) => a.to === i);
  const recipient = (i) => frame.states.find((a) => a.i === i);
  const choices = frame.states
    .map((h) => ({
      ...h,
      routes: network.nodes[h.i].links
        .filter((v) => free(v.i))
        .sort((a, b) => (recipient(a.i)?.water ?? -1) - (recipient(b.i)?.water ?? -1)),
    }))
    .sort(
      (a, b) =>
        Number(b.reserve >= Eflight && b.routes.some((v) => !recipient(v.i))) -
          Number(a.reserve >= Eflight && a.routes.some((v) => !recipient(v.i))) ||
        Number(b.reserve >= Eflight && b.routes.length > 0) -
          Number(a.reserve >= Eflight && a.routes.length > 0) ||
        b.reserve - a.reserve,
    );
  if (!choices.length)
    return showPanel(
      '<h2>Silence</h2><p>No habitat is available to transmit. Remaining carriers may still reach a new home.</p>',
    );
  const source = choices.find((a) => a.i === preferred) || choices[0];
  selection = { from: source.i, to: null };
  showPanel(
    '<div class="eyebrow">Mission control</div><h2>Carry life onward</h2><p>Try to sustain more habitats than the control. Seed an empty site or send water to a dry garden. Each launch costs ' +
      number(Eflight) +
      ' PJ.</p><label>Source garden<select id="source">' +
      choices
        .map(
          (a) =>
            '<option value="' +
            a.i +
            '">Site ' +
            a.i +
            ' · ' +
            number(a.reserve) +
            ' PJ · ' +
            a.routes.length +
            (a.routes.length === 1 ? ' target' : ' targets') +
            '</option>',
        )
        .join('') +
      '</select></label><label>Destination<select id="dest">' +
      (source.routes
        .map(
          (l) =>
            '<option value="' +
            l.i +
            '">Site ' +
            l.i +
            ' · ' +
            l.d.toFixed(2) +
            ' ly · ' +
            (recipient(l.i) ? 'water ' + number(recipient(l.i).water * 100) + '%' : 'empty') +
            '</option>',
        )
        .join('') || '<option>No free sites in range</option>') +
      '</select></label><p id="cost"></p><button id="transmit">Transmit request ↗</button><small id="receipt"></small><hr><div id="record"></div>',
  );
  $('source').value = source.i;
  $('source').onchange = (e) => relay(+e.target.value);
  const update = () => {
    const route = source.routes.find((v) => v.i === +$('dest').value);
    selection.to = route?.i;
    const n = network.nodes[source.i];
    $('cost').textContent = route
      ? 'Signal ' +
        Math.max(1, Math.ceil(Math.hypot(n.x, n.y) / DT)) * DT +
        ' yr · flight ' +
        number(Math.ceil(route.d / SPEED / DT) * DT) +
        ' yr. Landing can fail.'
      : 'Try another garden.';
    $('transmit').disabled = !route || !online || source.reserve < Eflight;
    if (source.reserve < Eflight) $('receipt').textContent = 'Insufficient reserve';
  };
  $('dest').onchange = update;
  update();
  logbook();
  $('transmit').onclick = async () => {
    const order = { ...selection };
    $('transmit').disabled = true;
    try {
      const record = local
        ? localSignal(order)
        : await (
            await fetch('/api/signals', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(order),
            })
          ).json();
      if ($('receipt')) $('receipt').textContent = record.error || 'Queued · ' + record.id;
    } catch {
      if ($('receipt')) $('receipt').textContent = 'No acknowledgement. Check the log.';
    }
    setTimeout(() => {
      if ($('source') && selection?.from === order.from) update();
    }, 6100);
  };
}
$('lab').onclick = () => relay();
function logbook() {
  if (!$('record')) return;
  $('record').innerHTML =
    '<small>Shared ' +
    data.living.active +
    ' · Control ' +
    data.control.active +
    '</small><h3>Recent signals</h3>' +
    (data.live.orders
      .slice(-5)
      .reverse()
      .map(
        (o) =>
          '<p>' +
          o.from +
          ' → ' +
          o.to +
          ' · ' +
          (o.result || 'Signal in transit') +
          '<br><small>' +
          o.id +
          (o.eta ? ' · ETA ' + number(o.eta * DT) + ' yr' : '') +
          '</small></p>',
      )
      .join('') || 'Awaiting first transmission');
}
function ingest(next) {
  data = next;
  online = local || Date.now() - next.live.time < 12500;
  $('online').textContent = local ? 'Local' : online ? 'Live · ' + next.living.active : 'Stalled';
  $('online').style.color = online ? 'var(--mint)' : 'var(--honey)';
  const { frame, arrivals, stride } = next.live;
  if (next.history) network.frames = next.history;
  network.frames = network.frames.filter((v) => v.k % stride === 0 && v.k < frame.k);
  network.frames.push(frame);
  network.arrivals = arrivals;
  logbook();
}
async function poll() {
  try {
    const response = await fetch(
      data && data.live.frame.k - network.frames.at(-2).k < data.live.stride
        ? '/api/live'
        : '/api/history',
      { signal: AbortSignal.timeout(4500) },
    );
    if (!response.ok) throw Error();
    ingest(await response.json());
  } catch {
    online = false;
    $('online').textContent = 'Reconnecting';
  }
  setTimeout(poll, 1300);
}
const localOrders = [];
function localSignal(order) {
  const n = network.nodes[order.from];
  const o = {
    ...order,
    id: 'local-' + (localOrders.length + 1),
    due: data.live.frame.k + Math.max(1, Math.ceil(Math.hypot(n.x, n.y) / DT)),
  };
  localOrders.push(o);
  return o;
}
function standalone() {
  const a = createGarden(814),
    b = createGarden(814);
  const history = [a.frame()];
  for (let i = 1; i <= 1120; i++) {
    a.step();
    b.step();
    if (i % 8 === 0) history.push(a.frame());
  }
  const refresh = (history) => {
    const frame = a.frame(),
      base = b.frame();
    const summary = (v) => ({ tick: v.k, active: v.states.length, worker: 'Browser' });
    ingest({
      history,
      living: summary(frame),
      control: summary(base),
      replica: 'Offline',
      live: { frame, stride: 8, orders: localOrders, arrivals: a.save().arrivals },
    });
  };
  refresh(history);
  setInterval(() => {
    a.step(localOrders);
    b.step();
    refresh();
  }, 2200);
}
if (local) standalone();
else poll();
$('splash').hidden = true;
display();
requestAnimationFrame(loop);
