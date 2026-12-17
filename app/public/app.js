// ESPEFlix - cliente web (SPA sin dependencias).
// La sesión la mantiene una cookie HttpOnly; para llamar a la API se pide un JWT de corta
// duración a /auth/token, que se guarda SOLO en memoria y se envía como Bearer.

const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
const state = { user: null, token: null, tokenExp: 0, config: { faultInjection: false } };

// ---------------------------------------------------------------- utilidades
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('es-EC'));
const year = (d) => (d ? String(d).slice(0, 4) : '—');
const can = (perm) => state.user?.permissions?.includes(perm);

function hue(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}
function posterBg(title) {
  const h = hue(title);
  return `background: linear-gradient(135deg, hsl(${h} 65% 32%) 0%, hsl(${(h + 40) % 360} 70% 18%) 55%, #0d0d0d 100%)`;
}

function toast(msg, { error = false, detail } = {}) {
  const el = document.createElement('div');
  el.className = `toast${error ? ' error' : ''}`;
  el.innerHTML = `${esc(msg)}${detail ? `<small>${esc(detail)}</small>` : ''}`;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), error ? 7000 : 4000);
}

// ---------------------------------------------------------------- API
class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

async function getToken(force = false) {
  if (!force && state.token && Date.now() < state.tokenExp - 10_000) return state.token;
  const res = await fetch('/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  const t = await res.json();
  state.token = t.access_token;
  state.tokenExp = Date.now() + t.expires_in * 1000;
  return state.token;
}

async function api(path, { method = 'GET', body, headers = {} } = {}, retry = true) {
  const token = await getToken();
  const res = await fetch(`/api${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (res.status === 401 && retry) {
    await getToken(true);
    return api(path, { method, body, headers }, false);
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

function showError(err) {
  const e = err?.body?.error;
  const fields = e?.details?.fields ? Object.entries(e.details.fields).map(([k, v]) => `${k}: ${v}`).join(' · ') : '';
  toast(`${err.status ?? ''} ${e?.message ?? err.message}`, { error: true, detail: [fields, e?.requestId && `requestId ${e.requestId}`].filter(Boolean).join(' | ') });
}

// ---------------------------------------------------------------- tarjetas
function card(item, { kind, rank } = {}) {
  const k = kind ?? item.kind ?? 'movie';
  const title = k === 'season' && item.show_title ? item.show_title : item.title;
  const sub = k === 'season' ? item.title : item.original_title && item.original_title !== item.title ? item.original_title : '';
  const id = k === 'season' ? item.tv_show_id : item.id;
  const openKind = k === 'movie' ? 'movie' : 'show';
  const hours = item.hours_viewed ? `<b>${fmt(item.hours_viewed)} h</b>` : '';
  return `<div class="card" data-open="${openKind}" data-id="${id}" title="${esc(sub || title)}">
      <div class="poster" style="${posterBg(title)}">
        ${rank ? `<span class="rank">${rank}</span>` : ''}
        <span class="kind">${k === 'movie' ? 'PELÍCULA' : 'SERIE'}</span>
        <span class="ttl">${esc(title)}</span>
      </div>
      <div class="meta"><span>${esc(sub ? sub.slice(0, 34) : item.views ? `${fmt(item.views)} vistas` : year(item.release_date))}</span>${hours}</div>
    </div>`;
}

document.addEventListener('click', (ev) => {
  const c = ev.target.closest('[data-open]');
  if (c) openDetail(c.dataset.open, c.dataset.id);
  if (ev.target.closest('[data-close]')) closeModal();
});
document.addEventListener('keydown', (ev) => ev.key === 'Escape' && closeModal());

// ---------------------------------------------------------------- detalle
function openModal(html) {
  $('#modal-body').innerHTML = html;
  $('#modal').hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeModal() {
  $('#modal').hidden = true;
  document.body.style.overflow = '';
}

async function openDetail(kind, id) {
  try {
    if (kind === 'movie') {
      const m = await api(`/movies/${id}`);
      openModal(`<div class="detail-hero" style="${posterBg(m.title)}"><h2>${esc(m.title)}</h2></div>
        <div class="detail-body">
          <div class="facts"><span class="ok">Película</span><span>${year(m.release_date)}</span>
            <span>${m.runtime ? `${m.runtime} min` : 'Duración n/d'}</span><span>Idioma: ${esc(m.locale ?? 'n/d')}</span>
            <span>${m.available_globally ? 'Disponible globalmente' : 'Disponible solo en EE. UU.'}</span><span class="muted">id ${m.id}</span></div>
          ${m.original_title && m.original_title !== m.title ? `<p>Título original: <b>${esc(m.original_title)}</b></p>` : ''}
          <div class="statgrid">
            <div class="stat"><b>${fmt(m.stats.hours_viewed)}</b><span>Horas vistas (view_summary)</span></div>
            <div class="stat"><b>${fmt(m.stats.views)}</b><span>Visualizaciones</span></div>
            <div class="stat"><b>${m.stats.best_weekly_rank ? `#${m.stats.best_weekly_rank}` : '—'}</b><span>Mejor puesto semanal</span></div>
            <div class="stat"><b>${fmt(m.stats.weeks_in_top10)}</b><span>Semanas en el Top 10</span></div>
          </div>
          <p class="muted">Registrada: ${new Date(m.created_date).toLocaleString('es-EC')} · Modificada: ${new Date(m.modified_date).toLocaleString('es-EC')}</p>
        </div>`);
    } else {
      const s = await api(`/tv-shows/${id}`);
      openModal(`<div class="detail-hero" style="${posterBg(s.title)}"><h2>${esc(s.title)}</h2></div>
        <div class="detail-body">
          <div class="facts"><span class="ok">Serie</span><span>${year(s.release_date)}</span>
            <span>${s.seasons.length} temporada(s)</span><span>Idioma: ${esc(s.locale ?? 'n/d')}</span>
            <span>${s.available_globally ? 'Disponible globalmente' : 'Disponible solo en EE. UU.'}</span><span class="muted">id ${s.id}</span></div>
          ${s.original_title && s.original_title !== s.title ? `<p>Título original: <b>${esc(s.original_title)}</b></p>` : ''}
          <div class="statgrid">
            <div class="stat"><b>${fmt(s.stats.hours_viewed)}</b><span>Horas vistas (todas las temporadas)</span></div>
            <div class="stat"><b>${fmt(s.stats.views)}</b><span>Visualizaciones</span></div>
            <div class="stat"><b>${s.stats.best_weekly_rank ? `#${s.stats.best_weekly_rank}` : '—'}</b><span>Mejor puesto semanal</span></div>
          </div>
          <h3>Temporadas</h3>
          <div class="seasons">${
            s.seasons.length
              ? s.seasons
                  .map(
                    (se) => `<div class="season"><div class="num">${se.season_number ?? '·'}</div>
                <div><div class="t">${esc(se.title)}</div><div class="d">${se.release_date ?? 'Fecha n/d'} · ${se.runtime ? `${fmt(se.runtime)} min` : 'duración n/d'} · id ${se.id}</div></div>
                <div class="muted">${se.hours_viewed ? `${fmt(se.hours_viewed)} h vistas` : ''}</div></div>`,
                  )
                  .join('')
              : '<p class="muted">Esta serie no tiene temporadas registradas.</p>'
          }</div>
        </div>`);
    }
  } catch (err) {
    showError(err);
  }
}

// ---------------------------------------------------------------- vistas
async function viewHome() {
  view.innerHTML = '<div class="empty">Cargando catálogo…</div>';
  const d = await api('/home');
  const byHours = (a, b) => Number(b.hours_viewed) - Number(a.hours_viewed);
  // view_summary trae dos listas semanales (inglés / otros idiomas); se muestran las 10 con más horas
  const movies = d.weeklyTop.filter((x) => x.kind === 'movie').sort(byHours).slice(0, 10);
  const seasons = d.weeklyTop.filter((x) => x.kind === 'season').sort(byHours).slice(0, 10);
  const hero = movies[0] ?? d.topMovies[0];
  const o = d.overview;
  view.innerHTML = `
    <section class="hero" style="${posterBg(hero.title)}">
      <div class="hero-content">
        <div class="badge"><span class="top10">TOP<br>10</span> N.º 1 en películas esta semana</div>
        <h1>${esc(hero.title)}</h1>
        <p>${fmt(hero.hours_viewed)} horas vistas en la semana del ${esc(hero.start_date)} al ${esc(hero.end_date)} · ${hero.runtime ? `${hero.runtime} min` : ''} · ${hero.cumulative_weeks_in_top10 ?? 1} semana(s) en el Top 10</p>
        <div class="actions"><button class="btn" data-open="movie" data-id="${hero.id}">▶ Ver detalle</button>
          <a class="btn btn-gray" href="#/estadisticas">ⓘ Estadísticas</a></div>
        <div class="kpis">
          <div class="kpi"><b>${fmt(o.movies)}</b><span>Películas</span></div>
          <div class="kpi"><b>${fmt(o.tv_shows)}</b><span>Series</span></div>
          <div class="kpi"><b>${fmt(o.seasons)}</b><span>Temporadas</span></div>
          <div class="kpi"><b>${fmt(Math.round(o.total_hours / 1e6))} M</b><span>Horas vistas (2023-2024)</span></div>
        </div>
      </div>
    </section>
    <section class="section"><h2>Top 10 películas de la semana <small>por horas vistas · view_summary · semana al ${esc(o.last_week)}</small></h2>
      <div class="row">${movies.map((m, i) => card(m, { kind: 'movie', rank: i + 1 })).join('')}</div></section>
    <section class="section"><h2>Top 10 series de la semana <small>temporadas más vistas</small></h2>
      <div class="row">${seasons.map((s, i) => card(s, { kind: 'season', rank: i + 1 })).join('')}</div></section>
    <section class="section"><h2>Películas más vistas <small>reportes semestrales 2023-2024</small></h2>
      <div class="row">${d.topMovies.map((m) => card(m, { kind: 'movie' })).join('')}</div></section>
    <section class="section"><h2>Series más vistas <small>suma de todas sus temporadas</small></h2>
      <div class="row">${d.topShows.map((s) => card(s, { kind: 'show' })).join('')}</div></section>`;
}

async function viewList(kind, params) {
  const isMovie = kind === 'movie';
  const page = Number(params.get('page') ?? 1);
  const q = params.get('q') ?? '';
  view.innerHTML = '<div class="empty">Cargando…</div>';
  const data = await api(`/${isMovie ? 'movies' : 'tv-shows'}?page=${page}&size=30&q=${encodeURIComponent(q)}`);
  const pages = Math.max(1, Math.ceil(data.total / 30));
  const base = isMovie ? '#/peliculas' : '#/series';
  view.innerHTML = `<section class="section">
    <h2>${isMovie ? 'Películas' : 'Series'} <small>${fmt(data.total)} títulos${q ? ` que contienen “${esc(q)}”` : ''}</small></h2>
    <form class="toolbar" id="list-search"><input name="q" value="${esc(q)}" placeholder="Buscar por título" maxlength="100" />
      <button class="btn btn-sm btn-red">Buscar</button>${q ? `<a class="btn btn-sm btn-ghost" href="${base}">Limpiar</a>` : ''}</form>
    ${data.items.length ? `<div class="grid">${data.items.map((it) => card(it, { kind: isMovie ? 'movie' : 'show' })).join('')}</div>` : '<div class="empty">Sin resultados</div>'}
    <div class="pager">${page > 1 ? `<a class="btn btn-sm btn-ghost" href="${base}?page=${page - 1}&q=${encodeURIComponent(q)}">‹ Anterior</a>` : ''}
      <span>Página ${page} de ${fmt(pages)}</span>
      ${page < pages ? `<a class="btn btn-sm btn-ghost" href="${base}?page=${page + 1}&q=${encodeURIComponent(q)}">Siguiente ›</a>` : ''}</div>
  </section>`;
  $('#list-search').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `${base}?q=${encodeURIComponent(new FormData(e.target).get('q'))}`;
  });
}

async function viewSearch(params) {
  const q = (params.get('q') ?? '').trim();
  view.innerHTML = '<div class="empty">Buscando…</div>';
  const [m, s] = await Promise.all([
    api(`/movies?size=30&q=${encodeURIComponent(q)}`),
    api(`/tv-shows?size=30&q=${encodeURIComponent(q)}`),
  ]);
  view.innerHTML = `<section class="section"><h2>Resultados para “${esc(q)}” <small>${fmt(m.total)} películas · ${fmt(s.total)} series</small></h2></section>
    <section class="section"><h2>Películas</h2>${m.items.length ? `<div class="grid">${m.items.map((x) => card(x, { kind: 'movie' })).join('')}</div>` : '<p class="muted">Sin películas.</p>'}</section>
    <section class="section"><h2>Series</h2>${s.items.length ? `<div class="grid">${s.items.map((x) => card(x, { kind: 'show' })).join('')}</div>` : '<p class="muted">Sin series.</p>'}</section>`;
}

async function viewStats(params) {
  view.innerHTML = '<div class="empty">Calculando estadísticas…</div>';
  const end = params.get('semana') ?? '';
  const [dash, weekly] = await Promise.all([api('/stats/dashboard'), api(`/stats/weekly${end ? `?end=${end}` : ''}`)]);
  const max = Math.max(...dash.byLocale.map((x) => Number(x.hours_viewed)));
  const rows = (kind) =>
    weekly.items
      .filter((x) => x.kind === kind)
      .map(
        (x) => `<tr data-open="${kind === 'movie' ? 'movie' : 'show'}" data-id="${kind === 'movie' ? x.id : x.tv_show_id}" style="cursor:pointer">
          <td><b>#${x.view_rank}</b></td><td>${esc(kind === 'movie' ? x.title : `${x.show_title} · ${x.title}`)}</td>
          <td>${fmt(x.hours_viewed)}</td><td>${fmt(x.views)}</td><td>${fmt(x.cumulative_weeks_in_top10)}</td></tr>`,
      )
      .join('');
  view.innerHTML = `<section class="section">
    <h2>Estadísticas de visualización <small>fuente: tabla view_summary (${fmt(dash.overview.view_summaries)} registros)</small></h2>
    <div class="kpis">
      <div class="kpi"><b>${fmt(dash.overview.movies)}</b><span>Películas activas</span></div>
      <div class="kpi"><b>${fmt(dash.overview.tv_shows)}</b><span>Series activas</span></div>
      <div class="kpi"><b>${fmt(dash.overview.seasons)}</b><span>Temporadas activas</span></div>
      <div class="kpi"><b>${fmt(dash.overview.total_hours)}</b><span>Horas vistas (semestrales)</span></div>
    </div></section>
    <section class="section cols">
      <div class="panel"><div class="toolbar"><h3 style="margin:0">Top 10 semanal</h3>
        <select id="week">${weekly.weeks.map((w) => `<option value="${w.end_date}" ${w.end_date === (end || weekly.weeks[0]?.end_date) ? 'selected' : ''}>${w.start_date} → ${w.end_date}</option>`).join('')}</select></div>
        <h4>Películas</h4><table class="data"><thead><tr><th>#</th><th>Título</th><th>Horas</th><th>Vistas</th><th>Semanas</th></tr></thead><tbody>${rows('movie')}</tbody></table>
        <h4>Series (temporadas)</h4><table class="data"><thead><tr><th>#</th><th>Título</th><th>Horas</th><th>Vistas</th><th>Semanas</th></tr></thead><tbody>${rows('season')}</tbody></table>
      </div>
      <div class="panel"><h3 style="margin-top:0">Horas vistas por idioma (películas)</h3>
        <div class="bars">${dash.byLocale.map((x) => `<div class="bar"><span>${esc(x.locale)}</span><div class="track"><div class="fill" style="width:${((Number(x.hours_viewed) / max) * 100).toFixed(1)}%"></div></div><span>${fmt(x.hours_viewed)} h</span></div>`).join('')}</div>
        <h3>Series más vistas</h3>
        <table class="data"><tbody>${dash.topShows.map((s, i) => `<tr data-open="show" data-id="${s.id}" style="cursor:pointer"><td>${i + 1}</td><td>${esc(s.title)}</td><td>${fmt(s.hours_viewed)} h</td></tr>`).join('')}</tbody></table>
      </div>
    </section>`;
  $('#week').addEventListener('change', (e) => (location.hash = `#/estadisticas?semana=${e.target.value}`));
}

// ---------------------------------------------------------------- administración (CRUD)
const ADMIN_TABS = [
  ['movies', 'Películas'],
  ['shows', 'Series'],
  ['seasons', 'Temporadas'],
  ['tx', 'Serie + temporadas (transacción)'],
  ['users', 'Usuarios y roles'],
  ['audit', 'Auditoría'],
];

async function viewAdmin(params) {
  const tab = params.get('tab') ?? 'movies';
  const readonly = !can('write:catalog');
  view.innerHTML = `<section class="section"><h2>Administración de contenidos ${readonly ? '<small>(su rol solo permite consultar: las operaciones serán rechazadas con 403)</small>' : ''}</h2>
    <div class="tabs">${ADMIN_TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div id="admin-body"></div></section>`;
  view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => (location.hash = `#/admin?tab=${b.dataset.tab}`)));
  const body = $('#admin-body');
  const handlers = { movies: adminMovies, shows: adminShows, seasons: adminSeasons, tx: adminTx, users: adminUsers, audit: adminAudit };
  await handlers[tab](body, params);
}

function formValues(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.dataset.type === 'int') out[el.name] = el.value === '' ? null : Number(el.value);
    else out[el.name] = el.value === '' ? null : el.value;
  }
  return out;
}

function crudTable(cols, items, renderActions) {
  if (!items.length) return '<div class="empty">Sin registros</div>';
  return `<table class="data"><thead><tr>${cols.map((c) => `<th>${c[1]}</th>`).join('')}<th></th></tr></thead><tbody>
    ${items.map((it) => `<tr>${cols.map(([k]) => `<td>${esc(it[k] ?? '—')}</td>`).join('')}<td class="actions">${renderActions(it)}</td></tr>`).join('')}
  </tbody></table>`;
}

/** Componente genérico de CRUD (lista con búsqueda + formulario crear/editar + eliminar). */
async function crudPanel(body, cfg) {
  let editing = null;
  let q = '';
  let page = 1;
  body.innerHTML = `<div class="cols">
      <div class="panel"><form class="toolbar" id="crud-search"><input name="q" placeholder="Buscar por título" maxlength="100" />
        <button class="btn btn-sm btn-red">Buscar</button><span class="muted" id="crud-total"></span></form>
        <div id="crud-list"></div><div class="pager" id="crud-pager"></div></div>
      <div class="panel"><form class="crud" id="crud-form" novalidate></form></div>
    </div>`;

  const renderForm = () => {
    const f = $('#crud-form');
    f.innerHTML = `<h3>${editing ? `Editar ${cfg.label} #${editing.id}` : `Registrar ${cfg.label}`}</h3>${cfg.fields(editing ?? {})}
      <div class="err" id="crud-err"></div>
      <div style="display:flex; gap:8px"><button class="btn btn-red" type="submit">${editing ? 'Guardar cambios' : 'Registrar'}</button>
      ${editing ? '<button class="btn btn-ghost" type="button" id="crud-cancel">Cancelar</button>' : ''}</div>`;
    $('#crud-cancel')?.addEventListener('click', () => {
      editing = null;
      renderForm();
    });
  };

  const load = async () => {
    const data = await api(`${cfg.path}?size=12&page=${page}&q=${encodeURIComponent(q)}${cfg.extraQuery ?? ''}`);
    $('#crud-total').textContent = `${fmt(data.total)} registros`;
    $('#crud-list').innerHTML = crudTable(cfg.columns, data.items, (it) =>
      `<button class="btn btn-sm btn-ghost" data-edit="${it.id}">Editar</button> <button class="btn btn-sm btn-danger" data-del="${it.id}">Eliminar</button>`,
    );
    const pages = Math.max(1, Math.ceil(data.total / 12));
    $('#crud-pager').innerHTML = `<button class="btn btn-sm btn-ghost" ${page <= 1 ? 'disabled' : ''} data-pg="-1">‹</button>
      <span>Página ${page} de ${fmt(pages)}</span><button class="btn btn-sm btn-ghost" ${page >= pages ? 'disabled' : ''} data-pg="1">›</button>`;
    body.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => { page += Number(b.dataset.pg); load().catch(showError); }));
    body.querySelectorAll('[data-edit]').forEach((b) =>
      b.addEventListener('click', async () => {
        editing = await api(`${cfg.path}/${b.dataset.edit}`).catch(showError);
        if (editing) renderForm();
      }),
    );
    body.querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm(`¿Eliminar ${cfg.label} #${b.dataset.del}? ${cfg.deleteNote ?? ''}`)) return;
        try {
          const r = await api(`${cfg.path}/${b.dataset.del}`, { method: 'DELETE' });
          toast(`${cfg.label} #${r.id} eliminada (eliminación lógica)${r.seasonsRemoved !== undefined ? ` · ${r.seasonsRemoved} temporada(s) en cascada` : ''}`);
          await load();
        } catch (err) {
          showError(err);
        }
      }),
    );
  };

  $('#crud-search').addEventListener('submit', (e) => {
    e.preventDefault();
    q = new FormData(e.target).get('q');
    page = 1;
    load().catch(showError);
  });
  $('#crud-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = formValues(e.target);
    try {
      const saved = editing
        ? await api(`${cfg.path}/${editing.id}`, { method: 'PUT', body: values })
        : await api(cfg.path, { method: 'POST', body: values });
      toast(`${cfg.label} #${saved.id} ${editing ? 'actualizada' : 'registrada'} correctamente`);
      editing = null;
      renderForm();
      q = saved.title;
      page = 1;
      $('#crud-search').q.value = q;
      await load();
    } catch (err) {
      const fields = err.body?.error?.details?.fields;
      $('#crud-err').textContent = fields ? Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join(' · ') : err.body?.error?.message ?? err.message;
      showError(err);
    }
  });
  renderForm();
  await load();
}

const input = (name, label, value, attrs = '') =>
  `<label>${label}<input name="${name}" value="${esc(value ?? '')}" ${attrs} /></label>`;
const checkbox = (name, label, value) =>
  `<label class="check"><input type="checkbox" name="${name}" ${value ? 'checked' : ''} /> ${label}</label>`;

function adminMovies(body) {
  return crudPanel(body, {
    label: 'Película',
    path: '/movies',
    columns: [['id', 'Id'], ['title', 'Título'], ['release_date', 'Estreno'], ['runtime', 'Min'], ['locale', 'Idioma']],
    deleteNote: 'Se conservará su historial en view_summary.',
    fields: (m) => `${input('title', 'Título *', m.title, 'maxlength="255" required')}
      ${input('original_title', 'Título original', m.original_title, 'maxlength="255"')}
      <div class="two">${input('release_date', 'Fecha de estreno', m.release_date, 'type="date"')}
      ${input('runtime', 'Duración (min)', m.runtime, 'type="number" min="1" max="1000" data-type="int"')}</div>
      <div class="two">${input('locale', 'Idioma (ej. en, es, ko)', m.locale, 'maxlength="10"')}
      ${checkbox('available_globally', 'Disponible globalmente', m.available_globally)}</div>`,
  });
}

function adminShows(body) {
  return crudPanel(body, {
    label: 'Serie',
    path: '/tv-shows',
    columns: [['id', 'Id'], ['title', 'Título'], ['release_date', 'Estreno'], ['seasons', 'Temp.'], ['locale', 'Idioma']],
    deleteNote: 'También se eliminarán lógicamente todas sus temporadas en la misma transacción.',
    fields: (s) => `${input('title', 'Título * (único)', s.title, 'maxlength="255" required')}
      ${input('original_title', 'Título original', s.original_title, 'maxlength="255"')}
      <div class="two">${input('release_date', 'Fecha de estreno', s.release_date, 'type="date"')}
      ${input('locale', 'Idioma', s.locale, 'maxlength="10"')}</div>
      ${checkbox('available_globally', 'Disponible globalmente', s.available_globally)}`,
  });
}

function adminSeasons(body, params) {
  const show = params.get('show');
  return crudPanel(body, {
    label: 'Temporada',
    path: '/seasons',
    extraQuery: show ? `&tv_show_id=${show}` : '',
    columns: [['id', 'Id'], ['tv_show_title', 'Serie'], ['season_number', 'N.º'], ['title', 'Título'], ['runtime', 'Min']],
    fields: (s) => `${input('tv_show_id', 'Id de la serie * (debe existir)', s.tv_show_id ?? show, 'type="number" min="1" data-type="int" required')}
      ${input('title', 'Título *', s.title, 'maxlength="255" required')}
      ${input('original_title', 'Título original', s.original_title, 'maxlength="255"')}
      <div class="two">${input('season_number', 'Número de temporada', s.season_number, 'type="number" min="0" data-type="int"')}
      ${input('runtime', 'Duración total (min)', s.runtime, 'type="number" min="1" data-type="int"')}</div>
      ${input('release_date', 'Fecha de estreno', s.release_date, 'type="date"')}`,
  });
}

function adminTx(body) {
  const seasonRow = (n) => `<div class="srow"><input name="n" type="number" min="0" value="${n}" title="Número" />
    <input name="t" placeholder="Título de la temporada" /><input name="r" type="number" min="1" placeholder="Min" />
    <input name="d" type="date" /><button type="button" class="btn btn-sm btn-ghost" data-rm>✕</button></div>`;
  body.innerHTML = `<div class="cols"><div class="panel"><form class="crud" id="tx-form" novalidate>
      <h3>Registrar una serie y sus temporadas en una sola transacción</h3>
      <p class="muted" style="margin:0">BEGIN → INSERT tv_show → INSERT season × N → INSERT audit_log → COMMIT. Si cualquier paso falla se ejecuta ROLLBACK y no queda ningún registro parcial.</p>
      ${input('title', 'Título de la serie *', '', 'maxlength="255"')}
      <div class="two">${input('release_date', 'Fecha de estreno', '', 'type="date"')}${input('locale', 'Idioma', 'es', 'maxlength="10"')}</div>
      <label>Temporadas (número · título · minutos · fecha)</label>
      <div class="seasons-editor" id="srows">${seasonRow(1)}</div>
      <button type="button" class="btn btn-sm btn-ghost" id="add-season">+ Agregar temporada</button>
      ${state.config.faultInjection ? checkbox('simulate', 'Simular un fallo en la última temporada (cabecera X-Simulate-Failure)', false) : ''}
      <div class="err" id="tx-err"></div>
      <button class="btn btn-red">Ejecutar transacción</button></form></div>
      <div class="panel"><h3 style="margin-top:0">Resultado</h3><pre class="code" id="tx-out">—</pre></div></div>`;
  let next = 2;
  $('#add-season').addEventListener('click', () => $('#srows').insertAdjacentHTML('beforeend', seasonRow(next++)));
  $('#srows').addEventListener('click', (e) => e.target.closest('[data-rm]')?.parentElement.remove());
  $('#tx-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const seasons = [...f.querySelectorAll('.srow')].map((r) => ({
      season_number: r.querySelector('[name=n]').value === '' ? null : Number(r.querySelector('[name=n]').value),
      title: r.querySelector('[name=t]').value,
      runtime: r.querySelector('[name=r]').value === '' ? null : Number(r.querySelector('[name=r]').value),
      release_date: r.querySelector('[name=d]').value || null,
    }));
    const payload = { show: { title: f.title.value, release_date: f.release_date.value || null, locale: f.locale.value || null, available_globally: true }, seasons };
    const headers = f.simulate?.checked ? { 'x-simulate-failure': 'true' } : {};
    try {
      const r = await api('/tv-shows/with-seasons', { method: 'POST', body: payload, headers });
      $('#tx-out').textContent = `COMMIT ✔ (HTTP 201)\n\n${JSON.stringify(r, null, 2)}`;
      $('#tx-err').textContent = '';
      toast(`Serie #${r.id} y ${r.seasons.length} temporada(s) registradas (COMMIT)`);
    } catch (err) {
      $('#tx-out').textContent = `${err.status === 400 ? 'RECHAZADO por validación: la transacción no llegó a iniciarse' : 'ROLLBACK ✖ (la transacción se revirtió)'} · HTTP ${err.status}\n\n${JSON.stringify(err.body, null, 2)}`;
      showError(err);
    }
  });
}

async function adminUsers(body) {
  const [users, roles] = await Promise.all([api('/admin/users'), api('/admin/roles')]);
  body.innerHTML = `<div class="cols"><div class="panel"><h3 style="margin-top:0">Usuarios federados (Auth0)</h3>
      <table class="data"><thead><tr><th>Id</th><th>Nombre</th><th>Correo</th><th>Proveedor</th><th>Último acceso</th><th>Rol</th></tr></thead><tbody>
      ${users.map((u) => `<tr><td>${u.id}</td><td>${esc(u.name)}</td><td>${esc(u.email ?? '—')}</td><td>${esc(u.provider)}</td>
        <td>${u.last_login ? new Date(u.last_login).toLocaleString('es-EC') : '—'}</td>
        <td><select data-user="${u.id}">${roles.map((r) => `<option ${r.code === u.role_code ? 'selected' : ''}>${r.code}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table></div>
      <div class="panel"><h3 style="margin-top:0">Roles y permisos</h3>${roles.map((r) => `<p><b>${r.code}</b> · ${esc(r.name)}<br><span class="muted">${esc(r.description)}</span><br>${r.permissions.map((p) => `<span class="pill">${p}</span>`).join(' ')}</p>`).join('')}</div></div>`;
  body.querySelectorAll('[data-user]').forEach((s) =>
    s.addEventListener('change', async () => {
      try {
        await api(`/admin/users/${s.dataset.user}/role`, { method: 'PUT', body: { role: s.value } });
        toast(`Rol del usuario #${s.dataset.user} cambiado a ${s.value}`);
      } catch (err) {
        showError(err);
        adminUsers(body);
      }
    }),
  );
}

async function adminAudit(body) {
  const rows = await api('/admin/audit');
  body.innerHTML = `<div class="panel"><h3 style="margin-top:0">Bitácora de auditoría (tabla audit_log, escrita dentro de cada transacción)</h3>
    <table class="data"><thead><tr><th>Id</th><th>Fecha</th><th>Acción</th><th>Entidad</th><th>Id</th><th>Actor</th><th>requestId</th><th>Detalle</th></tr></thead><tbody>
    ${rows.map((a) => `<tr><td>${a.id}</td><td>${new Date(a.occurred_at).toLocaleString('es-EC')}</td><td><span class="pill ${a.action === 'DELETE' ? 'red' : a.action.startsWith('CREATE') ? 'green' : 'amber'}">${a.action}</span></td>
      <td>${a.entity}</td><td>${a.entity_id ?? ''}</td><td>${esc(a.actor_sub)}</td><td style="font-family:Consolas;font-size:11px">${esc(a.request_id)}</td>
      <td style="font-family:Consolas;font-size:11px;max-width:320px">${esc(JSON.stringify(a.details))}</td></tr>`).join('')}
    </tbody></table></div>`;
}

// ---------------------------------------------------------------- seguridad / JWT
function decodeJwt(t) {
  const [h, p] = t.split('.');
  const dec = (s) => JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')));
  return { header: dec(h), payload: dec(p) };
}

async function rawCall(path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token !== undefined) headers.authorization = `Bearer ${token}`;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, www: res.headers.get('www-authenticate'), requestId: res.headers.get('x-request-id'), body: text };
}

async function viewSecurity() {
  const token = await getToken(true);
  const { header, payload } = decodeJwt(token);
  const sample = { title: `Prueba seguridad ${new Date().toLocaleTimeString('es-EC')}`, runtime: 100, locale: 'es' };
  const tests = [
    ['ok', 'Acceso con autenticación válida', 'GET /api/movies?size=2 con el JWT vigente de la sesión.', () => rawCall('/movies?size=2', { token })],
    ['none', 'Solicitud sin credenciales', 'GET /api/movies sin cabecera Authorization.', () => rawCall('/movies?size=2')],
    ['bad', 'JWT inválido (firma alterada)', 'Se modifica el último carácter de la firma del JWT.', () => rawCall('/movies?size=2', { token: token.slice(0, -2) + (token.endsWith('A') ? 'BB' : 'AA') })],
    ['forged', 'JWT falsificado (rol ADMIN inventado)', 'Se cambia el payload a role=ADMIN sin poder volver a firmar.', () => {
        const [h, , s] = token.split('.');
        const p = btoa(JSON.stringify({ ...payload, role: 'ADMIN', permissions: ['write:catalog', 'delete:catalog'] })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
        return rawCall('/movies?size=2', { token: `${h}.${p}.${s}` });
      }],
    ['expired', 'JWT caducado', 'Se solicita un JWT real con ttl de 5 s y se usa 12 s después (la API admite 5 s de desfase de reloj).', async () => {
        const r = await fetch('/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ttlSeconds: 5 }) });
        const short = (await r.json()).access_token;
        await new Promise((ok) => setTimeout(ok, 12000));
        return rawCall('/movies?size=2', { token: short });
      }],
    ['forbidden', 'Operación sin permiso', `POST /api/movies (requiere write:catalog). Su rol actual: ${state.user.role}.`, () => rawCall('/movies', { method: 'POST', token, body: sample })],
  ];
  view.innerHTML = `<section class="section"><h2>Seguridad: OAuth 2.0 + OIDC (Auth0) y JWT <small>pruebas reales contra la API</small></h2>
    <div class="stack"><div class="panel"><h3 style="margin-top:0">JWT de acceso actual (HS256, en memoria)</h3>
      <p class="muted">Emitido por ESPEFlix tras validar el ID token RS256 de Auth0. Caduca: ${new Date(payload.exp * 1000).toLocaleTimeString('es-EC')}</p>
      <pre class="code">${esc(token.replace(/\.([^.]+)$/, '.<firma>'))}</pre>
      <h4>Header</h4><pre class="code">${esc(JSON.stringify(header, null, 2))}</pre>
      <h4>Payload</h4><pre class="code">${esc(JSON.stringify(payload, null, 2))}</pre></div>
    <div class="panel"><h3 style="margin-top:0">Casos de prueba</h3><button class="btn btn-red btn-sm" id="run-all">Ejecutar todos</button>
      ${tests.map(([k, t, d]) => `<div class="sec-test" id="t-${k}"><div><h4>${t}</h4><p>${d}</p><button class="btn btn-sm btn-ghost" data-run="${k}">Ejecutar</button></div><pre class="code">—</pre></div>`).join('')}
    </div></div></section>`;
  const run = async (k) => {
    const [, , , fn] = tests.find((t) => t[0] === k);
    const out = $(`#t-${k} pre`);
    out.textContent = 'Ejecutando…';
    const r = await fn();
    let pretty = r.body;
    try {
      pretty = JSON.stringify(JSON.parse(r.body), null, 2);
    } catch {}
    if (pretty.length > 900) pretty = `${pretty.slice(0, 900)}…`;
    out.innerHTML = `<span class="status s${String(r.status)[0]}">HTTP ${r.status}</span>\n${r.www ? `WWW-Authenticate: ${esc(r.www)}\n` : ''}X-Request-Id: ${esc(r.requestId)}\n\n${esc(pretty)}`;
  };
  view.querySelectorAll('[data-run]').forEach((b) => b.addEventListener('click', () => run(b.dataset.run)));
  $('#run-all').addEventListener('click', async () => {
    for (const [k] of tests) await run(k);
  });
}

// ---------------------------------------------------------------- landing / login
function viewLanding() {
  const err = new URLSearchParams(location.search).get('login_error');
  view.innerHTML = `<div class="landing"><div class="login-card">
      <h1>Iniciar sesión</h1><p>Películas, series y estadísticas de NetflixDB. Autenticación federada con Auth0 (OAuth 2.0 + OpenID Connect).</p>
      ${err ? `<div class="alert alert-error">Inicio de sesión rechazado: ${esc(err)}</div>` : ''}
      <a class="btn" href="/auth/login?connection=google-oauth2"><b>G</b>&nbsp; Continuar con Google</a>
      <div class="sep">o</div>
      <a class="btn btn-red" href="/auth/login">Auth0 Universal Login (correo o Google)</a>
      <p class="note">Al iniciar sesión, Auth0 devuelve un código de autorización que el servidor canjea (PKCE + client secret) por un ID token firmado (RS256). El servidor valida el token y emite un JWT propio para proteger la API.</p>
    </div></div>`;
}

// ---------------------------------------------------------------- router
const routes = {
  '': viewHome,
  peliculas: (p) => viewList('movie', p),
  series: (p) => viewList('show', p),
  buscar: viewSearch,
  estadisticas: viewStats,
  admin: viewAdmin,
  seguridad: viewSecurity,
};

async function router() {
  closeModal();
  if (!state.user) return viewLanding();
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const params = new URLSearchParams(qs ?? '');
  document.querySelectorAll('.mainnav a').forEach((a) => a.classList.toggle('active', (a.dataset.route === 'home' ? '' : a.dataset.route) === path));
  const handler = routes[path] ?? viewHome;
  try {
    await handler(params);
    window.scrollTo(0, 0);
  } catch (err) {
    view.innerHTML = `<div class="section"><div class="alert alert-error">No se pudo cargar la vista: HTTP ${err.status ?? ''} ${esc(err.body?.error?.message ?? err.message)}<br>requestId: ${esc(err.body?.error?.requestId ?? '—')}</div></div>`;
  }
}

async function boot() {
  try {
    state.config = await fetch('/api/config').then((r) => r.json());
    const res = await fetch('/auth/me');
    if (res.ok) state.user = await res.json();
  } catch {
    /* sin sesión */
  }
  if (state.user) {
    $('#mainnav').hidden = false;
    $('#search-form').hidden = false;
    $('#userbox').hidden = false;
    $('#nav-admin').hidden = false;
    $('#user-name').textContent = state.user.name;
    $('#user-role').textContent = `${state.user.role} · ${state.user.provider}`;
    $('#user-role').className = `role ${state.user.role}`;
    if (state.user.picture) $('#user-pic').src = state.user.picture;
    if (location.search) history.replaceState(null, '', `/${location.hash}`);
  }
  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#search-input').value.trim();
    if (q) location.hash = `#/buscar?q=${encodeURIComponent(q)}`;
  });
  window.addEventListener('hashchange', router);
  router();
}

boot();
