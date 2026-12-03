// BANDROOM data layer: Supabase backend, with an in-memory demo backend for design previews (?demo).
import { CONFIG } from './config.js';

const params = new URLSearchParams(location.search);
export const DEMO = params.has('demo') || !CONFIG.url;
export const FAKE_DOMAIN = '@bandroom.app';
const unwrap = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

function sbBackend(sb) {
  return {
    async session() { const { data } = await sb.auth.getSession(); return data.session; },
    async signUp(display, username, password, code) {
      const { data, error } = await sb.auth.signUp({ email: username.toLowerCase() + FAKE_DOMAIN, password, options: { data: { display_name: display, username: username.toLowerCase(), join_code: code || '' } } });
      if (error) throw new Error(/already|Database error/i.test(error.message) ? 'That username is taken, the band is full, or the band code is wrong.' : error.message);
      if (!data.session) throw new Error('Email confirmation is on in Supabase. Turn it off in Auth settings.');
    },
    async signIn(username, password) {
      const email = unwrap(await sb.rpc('login_email', { p_username: username }));
      if (!email) throw new Error('Wrong username or password.');
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error('Wrong username or password.');
    },
    async signOut() { await sb.auth.signOut(); },
    async me() { const s = await this.session(); if (!s) return null; return unwrap(await sb.from('profiles').select('*').eq('id', s.user.id).single()); },
    async settings() { return unwrap(await sb.from('settings').select('*').eq('id', 1).single()); },
    async updateProfile(d, u) { unwrap(await sb.rpc('update_profile', { p_display: d, p_username: u })); },
    async mySongs() { return unwrap(await sb.from('songs').select('id,title,url,created_at').order('created_at')); },
    async addSong(title, url) { const s = await this.session(); unwrap(await sb.from('songs').insert({ title, url, owner: s.user.id })); },
    async editSong(id, title, url) { unwrap(await sb.from('songs').update({ title, url }).eq('id', id)); },
    async delSong(id) { unwrap(await sb.from('songs').delete().eq('id', id)); },
    async votingSongs() { return unwrap(await sb.rpc('voting_songs')); },
    async vote(id, pts) { unwrap(await sb.rpc('cast_vote', { p_song: id, p_points: pts })); },
    async rate(id, r, f) { unwrap(await sb.rpc('rate_song', { p_song: id, p_rating: r, p_feedback: f })); },
    async status() { return unwrap(await sb.rpc('my_status')); },
    async results() { return unwrap(await sb.rpc('results')); },
    async members() { return unwrap(await sb.from('profiles').select('id,display_name,username,is_admin,created_at').order('created_at')); },
    async adminSet(p) { unwrap(await sb.rpc('admin_set', { p_patch: p })); },
    async adminJoinCodeSet() { return unwrap(await sb.rpc('admin_join_code_set')); },
    async adminSongs() { return unwrap(await sb.rpc('admin_songs')); },
    async adminDelSong(id) { unwrap(await sb.rpc('admin_delete_song', { p_song: id })); },
    async adminStats() { return unwrap(await sb.rpc('admin_stats')); },
    async setlist() { return unwrap(await sb.rpc('setlist_get')); },
    async saveSetlist(items) { unwrap(await sb.rpc('setlist_save', { p_items: items })); },
  };
}

function demoBackend() {
  const q = new URLSearchParams(location.search);
  const phase = q.get('phase') || 'voting';
  const st = { submissions_open: phase === 'suggest', voting_open: phase === 'voting', voting_closed: phase === 'closed', reveal_submitters: !q.has('hide'), setlist_published: q.has('published'), max_members: 5 };
  const names = ['Omar Khaled', 'Karim Adel', 'Salma Nabil', 'Youssef Hany', 'Nour Hassan'];
  const members = names.map((n, i) => ({ id: 'u' + i, display_name: n, username: n.split(' ')[0].toLowerCase(), is_admin: i === 0, created_at: '2026-12-01' }));
  let meId = q.get('as') === 'member' ? 'u1' : 'u0';
  let loggedIn = !q.has('out');
  const T = [['Wish You Were Here', 'youtube.com/watch?v=IXdNnw99-Ic'], ['I Don\'t Love You', 'youtube.com/watch?v=fmI_Ndrxy14'], ['Hallelujah', 'youtube.com/watch?v=y8AWFf7EAc4'], ['Creep (Acoustic)', 'youtube.com/watch?v=XFkzRNyygfk'], ['Tadow', 'soundcloud.com/masego/tadow'], ['Hotel California', 'youtube.com/watch?v=09839DpTctU'], ['Fix You', 'youtube.com/watch?v=k4V3Mo61fJM'], ['Sunday Morning', 'youtube.com/watch?v=g3jrIVYwkbE'], ['Blackbird', 'youtube.com/watch?v=Man4Xw8Xypo'], ['Riptide', 'youtube.com/watch?v=uJ_1HMAGb4k']];
  const songs = T.map((t, i) => ({ id: 's' + i, owner: 'u' + (i % 5), title: t[0], url: 'https://' + t[1] }));
  const votes = { u0: { s1: 3, s2: 2, s6: 1 } }, ratings = { u0: { s1: [9, 'Needs a piano intro.'], s2: [8, ''] } };
  const wait = (v) => new Promise((r) => setTimeout(() => r(JSON.parse(JSON.stringify(v))), 60));
  let setlist = [{ id: 'a', kind: 'instrumental_intro', song_id: null, title: null, vocalist: null, notes: 'Slow piano swell, 8 bars' }, { id: 'b', kind: 'song', song_id: 's1', title: songs[1].title, url: songs[1].url, vocalist: 'Vocalist 1', intro: true, notes: 'Key change into the last chorus' }, { id: 'c', kind: 'guitar_solo', notes: '' }, { id: 'd', kind: 'song', song_id: 's2', title: songs[2].title, url: songs[2].url, vocalist: 'Duet', notes: '' }];
  return {
    async session() { return loggedIn ? { user: { id: meId } } : null; },
    async signUp() { loggedIn = true; }, async signIn() { loggedIn = true; }, async signOut() { loggedIn = false; },
    async me() { return loggedIn ? wait(members.find((m) => m.id === meId)) : null; },
    async settings() { return wait(st); },
    async updateProfile(d, u) { const m = members.find((x) => x.id === meId); m.display_name = d; m.username = u; },
    async mySongs() { return wait(songs.filter((s) => s.owner === meId).slice(0, 4)); },
    async addSong(t, u) { songs.push({ id: 'n' + songs.length, owner: meId, title: t, url: u }); }, async editSong() {}, async delSong() {},
    async votingSongs() { return wait(songs.map((s) => ({ id: s.id, title: s.title, url: s.url, my_points: votes[meId]?.[s.id] ?? null, my_rating: ratings[meId]?.[s.id]?.[0] ?? null, my_feedback: ratings[meId]?.[s.id]?.[1] ?? null })).sort((a, b) => (a.id * 7 % 5) - (b.id * 7 % 5) || a.id.localeCompare(b.id))); },
    async vote(id, p) { (votes[meId] ||= {})[id] = p; const used = Object.values(votes[meId]).reduce((a, b) => a + b, 0); if (used > 10) { votes[meId][id] = 0; throw new Error('You only have 10 points'); } },
    async rate(id, r, f) { (ratings[meId] ||= {})[id] = [r, f]; },
    async status() { const v = Object.values(votes[meId] || {}); return wait({ points_used: v.reduce((a, b) => a + b, 0), songs_scored: v.filter(Boolean).length, songs_rated: Object.keys(ratings[meId] || {}).length, songs_submitted: songs.filter((s) => s.owner === meId).length, total_songs: songs.length }); },
    async results() {
      if (!st.voting_closed) return [];
      const pts = [11, 12, 10, 9, 8, 7, 6, 5, 4, 2], avg = [9.2, 8.8, 8.4, 8.1, 7.9, 7.6, 7.2, 6.8, 6.5, 5.9];
      const fb = [['Perfect for an acoustic arrangement.', 'The flute would sound amazing here.'], ['We should try this with two vocalists.'], ['Needs a piano intro.'], ['Could work as a closing song.'], [], [], [], [], [], []];
      return wait(songs.map((s, i) => { const mx = 12, vs = Math.round(pts[i] / mx * 600) / 10, rs = Math.round(avg[i] * 40) / 10; return { id: s.id, title: s.title, url: s.url, total_points: pts[i], max_points: mx, avg_rating: avg[i], rating_count: 5 - (i % 2), voting_score: vs, rating_score: rs, band_score: Math.round((vs + rs) * 10) / 10, feedback: fb[i], submitter: st.reveal_submitters ? members.find((m) => m.id === s.owner).display_name : null }; }).sort((x, y) => y.band_score - x.band_score));
    },
    async members() { return wait(members); },
    async adminSet(p) { Object.assign(st, p); if (p.voting_closed) { st.voting_open = false; st.submissions_open = false; } if (p.voting_open) st.voting_closed = false; },
    async adminJoinCodeSet() { return wait(!!st.join_code); },
    async adminSongs() { return wait(songs.map((s) => ({ id: s.id, title: s.title, url: s.url, submitter: st.voting_closed && st.reveal_submitters ? members.find((m) => m.id === s.owner).display_name : null }))); },
    async adminDelSong() {}, async adminStats() { return wait({ members: 5, songs: songs.length, members_voted: 3, members_rated: 4, points_cast: 31 }); },
    async setlist() { return wait(setlist); }, async saveSetlist(items) { setlist = items; },
  };
}

export let api;
export async function initApi() {
  if (DEMO) { api = demoBackend(); return api; }
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
  const sb = createClient(CONFIG.url, CONFIG.key, { auth: { persistSession: true, autoRefreshToken: true } });
  api = sbBackend(sb);
  return api;
}
