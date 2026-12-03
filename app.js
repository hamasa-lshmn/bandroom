import { initApi, api as _a, DEMO } from './api.js';
let api;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const root = $('#app');
let me = null, settings = null, view = 0, pollSig = '';

const NAV = [['dashboard', 'Home'], ['suggest', 'Suggest'], ['vote', 'Vote'], ['results', 'Results'], ['setlist', 'Setlist'], ['profile', 'Profile']];
const KINDS = { song: 'Song', piano_solo: 'Piano Solo', guitar_solo: 'Guitar Solo', flute_solo: 'Flute Solo', vocal_duet: 'Vocal Duet', instrumental_break: 'Instrumental Break', instrumental_intro: 'Instrumental Intro' };

function toast(msg, bad) {
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg; document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show')); setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 500); }, 2800);
}
const guard = async (fn) => { try { return await fn(); } catch (e) { toast(e.message || 'Something went wrong', true); } };
const phaseOf = (s) => s.voting_closed ? (s.setlist_published ? 'setlist' : 'results') : s.voting_open ? 'voting' : s.submissions_open ? 'suggest' : 'paused';
const PHASE_LABEL = { suggest: 'Suggestions open', voting: 'Voting is live', results: 'Results are in', setlist: 'Setlist published', paused: 'Between rounds' };
const initials = (n) => (n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

document.addEventListener('pointermove', (e) => { document.body.style.setProperty('--mx', e.clientX + 'px'); document.body.style.setProperty('--my', e.clientY + 'px'); });

/* ---------- embeds ---------- */
function embedFor(url) {
  try {
    const u = new URL(url), h = u.hostname.replace(/^(www|m|open|on)\./, '');
    if (h === 'youtube.com' || h === 'youtu.be') {
      let id = h === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v') || u.pathname.split('/').filter(Boolean).pop();
      return { src: `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`, h: 220 };
    }
    if (h === 'spotify.com') return { src: 'https://open.spotify.com/embed' + u.pathname.replace(/^\/intl-\w+/, ''), h: 152 };
    if (h === 'soundcloud.com') return { src: 'https://w.soundcloud.com/player/?auto_play=true&visual=false&url=' + encodeURIComponent(url), h: 166 };
  } catch {}
  return null;
}
const PLAY = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
function bindPlayers(scope) {
  scope.querySelectorAll('[data-play]').forEach((b) => b.onclick = () => {
    const card = b.closest('.song, .rank, .songrow'); const holder = card.querySelector('.embedslot');
    if (holder.firstChild) { holder.innerHTML = ''; card.classList.remove('playing'); return; }
    const e = embedFor(b.dataset.play); if (!e) { window.open(b.dataset.play, '_blank', 'noopener'); return; }
    holder.innerHTML = `<div class="embed"><iframe src="${esc(e.src)}" height="${e.h}" allow="autoplay; encrypted-media; clipboard-write" allowfullscreen loading="lazy"></iframe></div>`;
    card.classList.add('playing');
  });
}

/* ---------- shell ---------- */
function shell(active, html) {
  const links = NAV.map(([k, l]) => `<a href="#/${k}" class="${active === k ? 'on' : ''}">${l}</a>`).join('') + (me.is_admin ? `<a href="#/admin" class="${active === 'admin' ? 'on' : ''}">Admin</a>` : '');
  root.innerHTML = `<header class="nav"><a class="brand" href="#/dashboard"><i></i>BANDROOM</a><nav class="links">${links}</nav>
  <a class="me" href="#/profile"><span class="avatar">${esc(initials(me.display_name))}</span><div><b>${esc(me.display_name)}</b><small>@${esc(me.username)}</small></div></a></header><main>${html}</main>`;
}
const head = (eyebrow, title, lede) => `<div class="head"><div class="eyebrow mono">${eyebrow}</div><h1 class="title">${title}</h1>${lede ? `<p class="lede">${lede}</p>` : ''}</div>`;

/* ---------- welcome ---------- */
function welcome(mode = 'join') {
  root.innerHTML = `<div class="welcome"><div class="record"></div><div class="wl">
    <div class="mono">A private room for five musicians</div>
    <h1><span>Welcome to</span>BANDROOM.</h1>
    <p class="lede serif" style="font-size:30px;color:var(--ink);font-style:italic;max-width:520px;line-height:1.15">Before we make some noise, tell us who you are.</p></div>
    <div class="panel"><div class="tabs mono"><button data-m="join" class="${mode === 'join' ? 'on' : ''}">Join the band</button><button data-m="in" class="${mode === 'in' ? 'on' : ''}">I'm back</button></div>
    <form id="af">
      ${mode === 'join' ? `<label class="f"><span class="mono">Display name</span><input name="display" maxlength="40" required placeholder="How the band knows you" autocomplete="name"></label>` : ''}
      <label class="f"><span class="mono">Username</span><input name="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" placeholder="letters, numbers, underscore" autocomplete="username" autocapitalize="none"></label>
      <label class="f"><span class="mono">Password</span><input name="password" type="password" required minlength="6" placeholder="at least 6 characters" autocomplete="${mode === 'join' ? 'new-password' : 'current-password'}"></label>
      ${mode === 'join' ? `<label class="f"><span class="mono">Band code</span><input name="code" maxlength="40" placeholder="Ask the band admin" autocomplete="off" autocapitalize="none"></label>` : ''}
      <div class="err" id="aerr"></div>
      <button class="btn pri" style="width:100%;justify-content:center">${mode === 'join' ? 'Enter the room' : 'Sign in'}</button></form>
    ${DEMO ? '<p class="mono" style="margin-top:20px;text-align:center">Design preview mode</p>' : ''}</div></div>`;
  root.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => welcome(b.dataset.m));
  $('#af').onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target), btn = e.target.querySelector('.btn'); btn.disabled = true; $('#aerr').textContent = '';
    try { mode === 'join' ? await api.signUp(f.get('display').trim(), f.get('username').trim(), f.get('password'), f.get('code').trim()) : await api.signIn(f.get('username').trim(), f.get('password')); await boot(); }
    catch (er) { $('#aerr').textContent = er.message; btn.disabled = false; }
  };
}

/* ---------- dashboard ---------- */
async function dashboard() {
  const [st, mine] = await Promise.all([api.status(), api.mySongs()]);
  const p = phaseOf(settings), order = ['suggest', 'voting', 'results', 'setlist'];
  const idx = p === 'paused' ? 0 : order.indexOf(p);
  const ph = [['01', 'Suggest', 'Bring songs'], ['02', 'Vote', 'Anonymously'], ['03', 'Results', 'The top ten'], ['04', 'Setlist', 'The night']].map((x, i) => `<div class="phase ${i < idx ? 'done' : i === idx ? 'now' : ''}"><div class="n">${x[0]}</div><div class="mono" style="color:inherit;margin-top:8px">${x[1]}</div><div style="font-size:13px;margin-top:2px">${x[2]}</div></div>`).join('');
  const hello = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 18 ? 'Good afternoon' : 'Good evening';
  const tile = (href, n, t, d, lock) => `<a class="tile ${lock ? 'lock' : ''}" href="#/${href}"><span class="mono">${n}</span><h3>${t}</h3><p>${d}</p><span class="arrow">&rarr;</span></a>`;
  shell('dashboard', head(`<span class="pill ${p === 'voting' ? 'live' : ''}">${PHASE_LABEL[p]}</span>`, `${hello}, <em>${esc(me.display_name.split(' ')[0])}.</em>`, 'Five musicians. One setlist. Every vote is anonymous, every voice counts the same.') +
    `<div class="phases">${ph}</div><div class="grid g3">
    ${tile('suggest', `${st.songs_submitted} of 5 songs`, 'Suggest', 'Bring the songs you want to play. Nobody will know they are yours.', !settings.submissions_open && !st.songs_submitted)}
    ${tile('vote', `${10 - st.points_used} points left`, 'Vote', 'Listen blind, spread your ten points, rate and leave a note.', !settings.voting_open && !settings.voting_closed)}
    ${tile('results', settings.voting_closed ? 'Unlocked' : 'Locked until voting closes', 'Results', 'The top ten, the scores and what the band wrote.', !settings.voting_closed)}
    </div><div class="grid g2" style="margin-top:22px">
    <a class="tile" href="#/setlist"><span class="mono">${settings.setlist_published ? 'Published' : 'In the making'}</span><h3>Our Setlist</h3><p>The running order, who sings what and every solo moment.</p><span class="arrow">&rarr;</span></a>
    <div class="tile" style="cursor:default"><span class="mono">Your voting</span><div class="stat" style="margin-top:14px"><span class="big">${st.points_used}</span><span class="serif" style="font-size:28px;color:var(--mute)">/ 10 points</span></div><p style="margin-top:10px">${st.songs_scored} songs scored, ${st.songs_rated} rated. Only you can see this.</p></div></div>`);
}

/* ---------- suggest ---------- */
async function suggest() {
  const songs = await api.mySongs();
  const open = settings.submissions_open, can = open && songs.length < 5;
  const rows = songs.map((s, i) => `<div class="songrow" data-id="${s.id}"><div class="no">${String(i + 1).padStart(2, '0')}</div><div class="t"><b>${esc(s.title)}</b><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a></div>
    ${!settings.voting_closed ? `<button class="btn sm" data-edit="${s.id}">Edit</button><button class="btn sm danger" data-del="${s.id}">Remove</button>` : ''}</div>`).join('');
  shell('suggest', head('Step one', 'Suggest <em>songs.</em>', 'Up to five. Just a name and a link. Your name stays hidden until the band reveals it, if the admin turns that on.') +
    `<div class="mono" style="margin-bottom:10px">${songs.length} of 5 used</div><div class="meter" style="margin-bottom:34px">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < songs.length ? 'on' : ''}"></i>`).join('')}</div>
    ${can ? `<form class="form-line" id="sf"><label class="f"><span class="mono">Song name</span><input name="title" required maxlength="120" placeholder="Wish You Were Here"></label>
      <label class="f"><span class="mono">YouTube, Spotify or SoundCloud link</span><input name="url" type="url" required placeholder="https://"></label><button class="btn pri">Add song</button></form>`
      : `<div class="empty" style="margin-bottom:36px;padding:44px"><h3>${open ? 'You have used all five.' : 'Suggestions are closed.'}</h3>${open ? 'Remove one to make room.' : 'The admin has closed the submission round.'}</div>`}
    <div class="sect" style="margin-top:20px"><h2>Your suggestions</h2></div>${rows || '<p class="lede">Nothing yet. The first song sets the mood.</p>'}`);
  const f = $('#sf');
  if (f) f.onsubmit = (e) => { e.preventDefault(); const d = new FormData(f); guard(async () => { await api.addSong(d.get('title').trim(), d.get('url').trim()); toast('Song added'); route(); }); };
  root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => guard(async () => { await api.delSong(b.dataset.del); toast('Removed'); route(); }));
  root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => {
    const s = songs.find((x) => x.id === b.dataset.edit); const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<form class="panel"><h3 style="font-size:36px;margin-bottom:24px">Edit song</h3><label class="f"><span class="mono">Song name</span><input name="t" value="${esc(s.title)}" required maxlength="120"></label><label class="f"><span class="mono">Link</span><input name="u" type="url" value="${esc(s.url)}" required></label><div style="display:flex;gap:10px"><button class="btn pri">Save</button><button type="button" class="btn" id="cx">Cancel</button></div></form>`;
    document.body.appendChild(m); $('#cx', m).onclick = () => m.remove();
    m.querySelector('form').onsubmit = (e) => { e.preventDefault(); const d = new FormData(e.target); guard(async () => { await api.editSong(s.id, d.get('t').trim(), d.get('u').trim()); m.remove(); toast('Saved'); route(); }); };
  });
}

/* ---------- vote ---------- */
async function vote() {
  if (!settings.voting_open && !settings.voting_closed) {
    return shell('vote', head('Step two', 'Anonymous <em>voting.</em>') + `<div class="empty"><h3>Not open yet.</h3>The admin will open voting once the suggestions are in.</div>`);
  }
  const songs = await api.votingSongs(); const open = settings.voting_open;
  const state = Object.fromEntries(songs.map((s) => [s.id, { p: s.my_points || 0, r: s.my_rating || 0, f: s.my_feedback || '' }]));
  const used = () => Object.values(state).reduce((a, s) => a + s.p, 0);
  const card = (s, i) => `<article class="song ${state[s.id].p ? 'voted' : ''}" data-id="${s.id}"><span class="idx">${String(i + 1).padStart(2, '0')}</span><div class="mono">Song ${String(i + 1).padStart(2, '0')}</div><h3>${esc(s.title)}</h3>
    <div class="play"><button class="pb" data-play="${esc(s.url)}" aria-label="Play">${PLAY}</button><div class="eq"><i></i><i></i><i></i><i></i></div><a class="mono" href="${esc(s.url)}" target="_blank" rel="noopener" style="text-decoration:none">Open link &nearr;</a></div><div class="embedslot"></div>
    <div class="mono">Your points <span class="saved">saved</span></div><div class="seg" data-pts>${[0, 1, 2, 3].map((n) => `<button data-n="${n}" class="${state[s.id].p === n ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="mono">Your rating</div><div class="rate" data-rate>${Array.from({ length: 10 }, (_, k) => `<button data-n="${k + 1}">${k + 1}</button>`).join('')}</div>
    <textarea data-fb rows="2" maxlength="600" placeholder="Anonymous note. “Needs a piano intro.”" ${open ? '' : 'disabled'}>${esc(state[s.id].f)}</textarea></article>`;
  shell('vote', head(open ? '<span class="pill live">Voting is live</span>' : 'Voting closed', 'Listen <em>blind.</em>', 'Ten points to spread, three at most on any song. Rate each 1 to 10. Nobody sees who suggested what, not even you.') +
    `<div class="budget"><span class="mono">Points</span><div class="pips" id="pips"></div><b id="left"></b></div><div class="cards">${songs.map(card).join('') || '<div class="empty" style="grid-column:1/-1"><h3>No songs yet.</h3></div>'}</div>`);
  const paint = () => {
    $('#pips').innerHTML = Array.from({ length: 10 }, (_, i) => `<i class="${i < used() ? 'on' : ''}"></i>`).join(''); $('#left').textContent = `${10 - used()} left`;
    root.querySelectorAll('.song').forEach((c) => {
      const s = state[c.dataset.id]; c.classList.toggle('voted', s.p > 0);
      c.querySelectorAll('[data-pts] button').forEach((b) => b.classList.toggle('on', +b.dataset.n === s.p));
      c.querySelectorAll('[data-rate] button').forEach((b) => { const n = +b.dataset.n; b.classList.toggle('on', n === s.r); b.classList.toggle('fill', n < s.r); });
    });
  };
  paint(); bindPlayers(root);
  const flash = (c) => { const e = $('.saved', c); e.classList.add('show'); setTimeout(() => e.classList.remove('show'), 1400); };
  if (!open) { root.querySelectorAll('.song button[data-n]').forEach((b) => b.disabled = true); return; }
  const timers = {};
  root.querySelectorAll('.song').forEach((c) => {
    const id = c.dataset.id, s = state[id];
    c.querySelectorAll('[data-pts] button').forEach((b) => b.onclick = async () => {
      const n = +b.dataset.n, prev = s.p; if (n === prev) return; s.p = n;
      if (used() > 10) { s.p = prev; return toast('You only have 10 points', true); }
      paint(); try { await api.vote(id, n); flash(c); } catch (e) { s.p = prev; paint(); toast(e.message, true); }
    });
    const saveRate = async () => { try { await api.rate(id, s.r || null, s.f); flash(c); } catch (e) { toast(e.message, true); } };
    c.querySelectorAll('[data-rate] button').forEach((b) => b.onclick = () => { s.r = +b.dataset.n === s.r ? 0 : +b.dataset.n; paint(); saveRate(); });
    const ta = $('[data-fb]', c); ta.oninput = () => { s.f = ta.value; clearTimeout(timers[id]); timers[id] = setTimeout(saveRate, 900); };
    ta.onblur = () => { clearTimeout(timers[id]); if (ta.value !== (songs.find((x) => x.id === id).my_feedback || '')) saveRate(); };
  });
}

/* ---------- results ---------- */
async function results() {
  if (!settings.voting_closed) return shell('results', head('Step three', 'The <em>results.</em>') + `<div class="empty"><h3>Sealed for now.</h3>The top ten, the scores and the feedback unlock the moment voting closes. No live peeking, for everyone's sake.</div>`);
  const all = await api.results(), top = all.slice(0, 10), max = Math.max(1, ...top.map((r) => r.max_points || 0));
  shell('results', head('Voting closed', 'The top <em>ten.</em>', 'Ranked by Band Score out of 100: 60% voting points plus 40% average rating. A recommendation, not a decision. The admin picks the setlist.') + (top.map((r, i) => `<article class="rank ${i === 0 ? 'first' : ''}"><div class="pos">${i + 1}</div>
    <div><div class="mono">${r.submitter ? `Suggested by <span class="by">${esc(r.submitter)}</span>` : 'Suggested by the band'}</div><h3>${esc(r.title)}</h3>
    <div class="bar"><i style="width:${r.band_score}%;animation-delay:${i * 80}ms"></i></div>
    <div style="display:flex;gap:12px;align-items:center"><button class="pb" style="width:38px;height:38px" data-play="${esc(r.url)}" aria-label="Play">${PLAY}</button><span class="mono">Listen</span></div><div class="embedslot"></div>
    ${r.feedback?.length ? `<div class="quotes">${r.feedback.map((f) => `<q>${esc(f)}</q>`).join('')}</div>` : ''}</div>
    <div class="nums"><div><b>${r.band_score}</b><span class="mono">Band score / 100</span></div><div><b>${r.total_points}<small>/${r.max_points}</small></b><span class="mono">Points \u00b7 ${r.voting_score}/60</span></div><div><b>${r.avg_rating ?? '\u2013'}<small>/10</small></b><span class="mono">Avg \u00b7 ${r.rating_score}/40</span></div><div><b>${r.rating_count}</b><span class="mono">Ratings</span></div></div></article>`).join('') || '<div class="empty"><h3>No songs were submitted.</h3></div>'));
  bindPlayers(root);
}

/* ---------- profile ---------- */
async function profile() {
  const [st, songs] = await Promise.all([api.status(), api.mySongs()]);
  shell('profile', head('Your corner', `${esc(me.display_name)}`, `@${esc(me.username)}`) +
    `<div class="grid g3" style="margin-bottom:44px"><div class="tile" style="min-height:150px"><span class="mono">Songs submitted</span><div class="big" style="margin-top:12px">${st.songs_submitted}<span class="serif" style="font-size:30px;color:var(--mute)"> / 5</span></div></div>
    <div class="tile" style="min-height:150px"><span class="mono">Points used</span><div class="big" style="margin-top:12px">${st.points_used}<span class="serif" style="font-size:30px;color:var(--mute)"> / 10</span></div></div>
    <div class="tile" style="min-height:150px"><span class="mono">Voting status</span><div class="serif" style="font-size:30px;margin-top:14px;line-height:1.1">${st.songs_scored} scored<br>${st.songs_rated} rated</div><p class="mono" style="margin-top:8px">Private to you</p></div></div>
    <div class="grid g2"><form id="pf" class="panel"><h3 style="font-size:34px;margin-bottom:24px">Edit profile</h3>
      <label class="f"><span class="mono">Display name</span><input name="d" value="${esc(me.display_name)}" required maxlength="40"></label>
      <label class="f"><span class="mono">Username</span><input name="u" value="${esc(me.username)}" required pattern="[A-Za-z0-9_]{3,20}"></label>
      <div style="display:flex;gap:10px"><button class="btn pri">Save</button><button type="button" class="btn" id="so">Sign out</button></div></form>
    <div class="panel"><h3 style="font-size:34px;margin-bottom:10px">Your songs</h3>${songs.map((s, i) => `<div class="songrow" style="padding:14px 0"><div class="no" style="font-size:26px;width:34px">${i + 1}</div><div class="t"><b style="font-size:21px">${esc(s.title)}</b></div></div>`).join('') || '<p class="lede">None yet.</p>'}<a class="btn sm" style="margin-top:20px" href="#/suggest">Manage songs</a></div></div>`);
  $('#pf').onsubmit = (e) => { e.preventDefault(); const d = new FormData(e.target); guard(async () => { await api.updateProfile(d.get('d').trim(), d.get('u').trim().toLowerCase()); me = await api.me(); toast('Profile saved'); route(); }); };
  $('#so').onclick = async () => { await api.signOut(); me = null; location.hash = ''; boot(); };
}

/* ---------- setlist ---------- */
async function setlist() {
  let items = await api.setlist(); const admin = me.is_admin;
  if (!admin && !settings.setlist_published) return shell('setlist', head('The night', 'Our <em>setlist.</em>') + `<div class="empty"><h3>Still being written.</h3>The admin will publish the running order when it is ready.</div>`);
  const pool = admin && settings.voting_closed ? (await api.results()).slice(0, 10) : [];
  const chip = (it) => it.kind === 'song' ? '' : `<span class="tag">${KINDS[it.kind]}</span>`;
  if (!admin) {
    shell('setlist', head('Published', 'Our <em>setlist.</em>', 'The running order for the night.') + items.map((it, i) => `<div class="sl ${it.kind !== 'song' ? 'moment' : ''}"><div class="n">${i + 1}</div><div><h4>${it.kind === 'song' ? esc(it.title) : KINDS[it.kind]}</h4>
      <div>${it.vocalist ? `<span class="tag">${esc(it.vocalist)}</span>` : ''}${it.intro ? '<span class="tag">Instrumental intro</span>' : ''}${it.solo ? `<span class="tag">Solo: ${esc(it.solo)}</span>` : ''}</div>${it.notes ? `<p class="lede" style="margin-top:10px;font-size:15px">${esc(it.notes)}</p>` : ''}</div></div>`).join('') || '<div class="empty"><h3>Empty for now.</h3></div>');
    return;
  }
  const draw = () => {
    $('#list').innerHTML = items.map((it, i) => `<div class="sl ${it.kind !== 'song' ? 'moment' : ''}" draggable="true" data-i="${i}"><div class="n">${i + 1}</div><div><span class="grab">&#8942;&#8942;</span>
      <h4>${it.kind === 'song' ? esc(it.title) : KINDS[it.kind]}</h4>
      <div class="row">${it.kind === 'song' || it.kind === 'vocal_duet' ? `<label><span class="mono">Vocals</span><select data-k="vocalist"><option value="">None</option>${['Vocalist 1', 'Vocalist 2', 'Duet'].map((v) => `<option ${it.vocalist === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>` : ''}
      ${it.kind === 'song' ? `<label><span class="mono">Solo moment</span><select data-k="solo"><option value="">None</option>${['Piano', 'Guitar', 'Flute'].map((v) => `<option ${it.solo === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label class="chk"><input type="checkbox" data-k="intro" ${it.intro ? 'checked' : ''}>Instrumental intro</label>` : ''}</div>
      <label class="f" style="margin:12px 0 0"><span class="mono">Notes and transitions</span><input data-k="notes" value="${esc(it.notes || '')}" placeholder="Key change, segue, count-in"></label>
      <button class="btn sm danger" style="margin-top:14px" data-rm="${i}">Remove</button></div></div>`).join('') || '<div class="empty"><h3>Build the night.</h3>Add songs from the winners, then drag to reorder.</div>';
    $('#list').querySelectorAll('.sl').forEach((el) => {
      const i = +el.dataset.i;
      el.querySelectorAll('[data-k]').forEach((f) => f.onchange = f.oninput = () => { items[i][f.dataset.k] = f.type === 'checkbox' ? f.checked : f.value; });
      el.querySelector('[data-rm]').onclick = () => { items.splice(i, 1); draw(); };
      el.ondragstart = (e) => { e.dataTransfer.setData('text', i); el.classList.add('drag'); };
      el.ondragend = () => el.classList.remove('drag');
      el.ondragover = (e) => { e.preventDefault(); el.classList.add('over'); }; el.ondragleave = () => el.classList.remove('over');
      el.ondrop = (e) => { e.preventDefault(); const from = +e.dataTransfer.getData('text'); const [m] = items.splice(from, 1); items.splice(i, 0, m); draw(); };
    });
    $('#list').querySelectorAll('.sl [data-k]').forEach(() => {});
    root.querySelectorAll('.sl .grab').forEach((g) => g.title = 'Drag to reorder');
  };
  shell('setlist', head(settings.setlist_published ? 'Published' : 'Draft', 'Our <em>setlist.</em>', 'Pick from the winners, drag to order, assign vocals, add solos and notes.') +
    `<div class="setwrap"><aside class="pool"><div class="mono" style="margin-bottom:8px">${settings.voting_closed ? 'Winning songs' : 'Available after voting closes'}</div>
    ${pool.map((r, i) => `<div class="it"><span>${i + 1}. ${esc(r.title)}</span><button data-add="${i}" aria-label="Add">+</button></div>`).join('')}
    <div class="mono" style="margin:20px 0 4px">Special moments</div><div class="moments">${Object.entries(KINDS).filter(([k]) => k !== 'song').map(([k, l]) => `<button data-m="${k}">${l}</button>`).join('')}</div></aside>
    <section><div id="list"></div><div style="display:flex;gap:12px;margin-top:20px;flex-wrap:wrap"><button class="btn pri" id="save">Save setlist</button><button class="btn" id="pub">${settings.setlist_published ? 'Unpublish' : 'Publish to the band'}</button></div></section></div>`);
  draw();
  root.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => { const r = pool[+b.dataset.add]; items.push({ kind: 'song', song_id: r.id, title: r.title, url: r.url, vocalist: '', notes: '' }); draw(); });
  root.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => { items.push({ kind: b.dataset.m, notes: '', vocalist: b.dataset.m === 'vocal_duet' ? 'Duet' : '' }); draw(); });
  const save = () => api.saveSetlist(items.map((x) => ({ kind: x.kind, song_id: x.song_id || '', vocalist: x.vocalist || '', intro: !!x.intro, solo: x.solo || '', notes: x.notes || '' })));
  $('#save').onclick = () => guard(async () => { await save(); toast('Setlist saved'); });
  $('#pub').onclick = () => guard(async () => { await save(); await api.adminSet({ setlist_published: !settings.setlist_published }); toast(settings.setlist_published ? 'Unpublished' : 'Published to the band'); await refreshSettings(); route(); });
}

/* ---------- admin ---------- */
async function admin() {
  if (!me.is_admin) { location.hash = '#/dashboard'; return; }
  const [mem, stats, songs, codeSet] = await Promise.all([api.members(), api.adminStats(), api.adminSongs(), api.adminJoinCodeSet()]);
  const s = settings;
  const ctl = (k, t, d, on, extra = '') => `<div class="ctl"><div><h4>${t}</h4><p>${d}</p></div><button class="sw ${on ? 'on' : ''}" data-set="${k}" ${extra} aria-label="${t}"></button></div>`;
  shell('admin', head('Band admin', 'The <em>controls.</em>', 'You run the rounds. Opening voting hides who suggested what. Results stay sealed until you close voting.') +
    `${ctl('submissions_open', 'Song submissions', 'Members can add, edit and remove their songs.', s.submissions_open)}
     ${ctl('voting_open', 'Voting', 'Open for anonymous points, ratings and feedback.', s.voting_open)}
     <div class="ctl"><div><h4>Close voting and unlock results</h4><p>One way for this round. Closes submissions too. Members see the top ten and the feedback.</p></div><button class="btn ${s.voting_closed ? '' : 'pri'}" id="close" ${s.voting_closed ? 'disabled' : ''}>${s.voting_closed ? 'Closed' : 'Close voting'}</button></div>
     ${ctl('reveal_submitters', 'Show who suggested each song', 'Only works after voting closes. Shown on by default once voting closes. Switch off to hide names.', s.reveal_submitters, !s.voting_closed ? 'disabled style="opacity:.3"' : '')}
     ${ctl('setlist_published', 'Publish final setlist', 'Members see the running order on the Setlist page.', s.setlist_published)}
     <div class="ctl"><div><h4>Band join code</h4><p>New members must enter this code to join. Share it only with the band. Leave it empty to keep joining open. ${codeSet ? 'A code is set. It is never shown here: type a new one to replace it, or save an empty field to remove it.' : 'No code set, joining is open.'}</p></div><form id="jcf" style="display:flex;gap:8px;align-items:center"><input name="jc" maxlength="40" placeholder="${codeSet ? 'Replace the code' : 'Set a code'}" autocapitalize="none" style="max-width:180px"><button class="btn sm">Save</button></form></div>
     <div class="sect"><h2>Participation</h2><span class="mono">No per-song numbers while live</span></div>
     <div class="grid g3"><div class="tile" style="min-height:130px"><span class="mono">Members</span><div class="big">${stats.members}<span class="serif" style="font-size:28px;color:var(--mute)"> / 5</span></div></div><div class="tile" style="min-height:130px"><span class="mono">Songs</span><div class="big">${stats.songs}</div></div><div class="tile" style="min-height:130px"><span class="mono">Members who voted</span><div class="big">${stats.members_voted}<span class="serif" style="font-size:28px;color:var(--mute)"> / ${stats.members}</span></div></div></div>
     <div class="sect"><h2>Members</h2></div><table>${mem.map((m) => `<tr><td>${esc(m.display_name)}</td><td class="mono">@${esc(m.username)}</td><td class="mono" style="text-align:right">${m.is_admin ? 'Admin' : 'Member'}</td></tr>`).join('')}</table>
     <div class="sect"><h2>Songs</h2><span class="mono">${songs.length} submitted</span></div><table>${songs.map((x) => `<tr><td><b class="serif" style="font-size:20px;font-weight:500">${esc(x.title)}</b></td><td class="mono">${x.submitter ? esc(x.submitter) : 'Hidden'}</td><td style="text-align:right">${s.voting_closed ? '' : `<button class="btn sm danger" data-rm="${x.id}">Remove</button>`}</td></tr>`).join('')}</table>`);
  root.querySelectorAll('[data-set]').forEach((b) => b.onclick = () => guard(async () => { await api.adminSet({ [b.dataset.set]: !s[b.dataset.set] }); await refreshSettings(); route(); }));
  root.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => guard(async () => { await api.adminDelSong(b.dataset.rm); route(); }));
  const jcf = $('#jcf'); if (jcf) jcf.onsubmit = (e) => { e.preventDefault(); guard(async () => { await api.adminSet({ join_code: new FormData(e.target).get('jc').trim() }); await refreshSettings(); route(); toast('Join code saved'); }); };
  const c = $('#close'); if (c) c.onclick = () => {
    const m = document.createElement('div'); m.className = 'modal'; m.innerHTML = `<div class="panel"><h3 style="font-size:36px;margin-bottom:12px">Close voting?</h3><p class="lede" style="margin-bottom:26px">Everyone's votes lock and the results unlock for the whole band. This cannot be undone.</p><div style="display:flex;gap:10px"><button class="btn pri" id="y">Close voting</button><button class="btn" id="n">Not yet</button></div></div>`;
    document.body.appendChild(m); $('#n', m).onclick = () => m.remove(); $('#y', m).onclick = () => guard(async () => { await api.adminSet({ voting_closed: true }); m.remove(); await refreshSettings(); route(); });
  };
}

/* ---------- router ---------- */
const ROUTES = { dashboard, suggest, vote, results, profile, setlist, admin };
async function route() {
  if (!me) return;
  const key = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?')[0], fn = ROUTES[key] || dashboard, my = ++view;
  document.querySelectorAll('.modal').forEach((m) => m.remove());
  try { await fn(); if (my === view) window.scrollTo(0, 0); } catch (e) { shell('', `<div class="empty"><h3>Something went off key.</h3>${esc(e.message)}</div>`); }
}
async function refreshSettings() { settings = await api.settings(); pollSig = JSON.stringify(settings); }
async function boot() {
  root.innerHTML = '<div class="loading"><i></i></div>';
  api = await initApi();
  me = await api.me();
  if (!me) return welcome();
  await refreshSettings(); route();
}
window.addEventListener('hashchange', route);
// keep every member in sync: when the admin changes a phase, refresh the page
setInterval(async () => {
  if (!me || document.hidden || DEMO) return;
  try { const s = await api.settings(), sig = JSON.stringify(s); if (sig !== pollSig) { settings = s; pollSig = sig; if (!document.querySelector('.modal') && !document.activeElement?.matches('input,textarea,select')) route(); } } catch {}
}, 6000);
boot();
