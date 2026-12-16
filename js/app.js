// MLB Now Batting – v9: Apple Sports look, portrait/landscape fit, broadcast delay
const $ = sel => document.querySelector(sel);

const gamesSelect = $("#gamesSelect");
const prevBtn = $("#prev");
const nextBtn = $("#next");
const refreshBtn = $("#refresh");
const delaySel = $("#delaySel");
const content = $("#content");
const ticker = $("#ticker");

let state = { games: [], idx: 0 };
let liveTimer = null;
let renderToken = 0;        // ignores slow responses for a game we've already left
let lastHtml = "";
const LIVE_REFRESH_MS = 5000; // check for a new batter every 5 seconds

// ---------- Broadcast delay ----------
// MLB keeps a snapshot of the game for every change. With a delay set, we show
// the snapshot from that many seconds ago, so the site matches a TV feed that
// runs behind live.
const DELAY_STEPS = Array.from({length:13}, (_,i)=>i*15);   // 0, 15, 30 … 180
delaySel.innerHTML = DELAY_STEPS.map(s =>
  `<option value="${s}">${s===0 ? 'Off (live)' : s<60 ? `${s} sec` : `${Math.floor(s/60)} min${s%60?` ${s%60} sec`:''}`}</option>`
).join('');
try{ const saved = localStorage.getItem('delaySecs'); if(saved && DELAY_STEPS.includes(Number(saved))) delaySel.value = saved; }catch{}
function delaySecs(){ return Number(delaySel.value) || 0; }

function utcTimecode(ms){
  const d = new Date(ms), p = n => String(n).padStart(2,'0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth()+1)}${p(d.getUTCDate())}_${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

async function fetchLiveFeed(gamePk){
  const base = `https://statsapi.mlb.com/api/v1.1/game/${gamePk}/feed/live`;
  const delay = delaySecs();
  if(!delay) return fetchJSON(base);
  const stamps = await fetchJSON(`${base}/timestamps`);
  if(!Array.isArray(stamps) || !stamps.length) return fetchJSON(base);
  const target = utcTimecode(Date.now() - delay*1000);
  // newest snapshot that is at least `delay` seconds old (timecodes sort as text)
  let pick = stamps[0];
  for(const t of stamps){ if(t <= target) pick = t; else break; }
  return fetchJSON(`${base}?timecode=${pick}`);
}

// ---------- Data helpers ----------
function startLiveRefresh(gamePk){
  if (liveTimer) clearInterval(liveTimer);
  liveTimer = setInterval(() => {
    const current = state.games[state.idx]?.gamePk;
    if (current === gamePk) renderGame(gamePk);
    else { clearInterval(liveTimer); liveTimer = null; }
  }, LIVE_REFRESH_MS);
}

function todayISO(){ const n=new Date(); return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}-${String(n.getDate()).padStart(2,'0')}`; }
async function fetchJSON(url){ const r=await fetch(url,{cache:'no-store'}); if(!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }
function gameLabel(g){ const a=g.teams.away.team.name, h=g.teams.home.team.name, ls=g.linescore||{}; return `${a} @ ${h}${ls.currentInning?` – ${ls.inningHalf||''} ${ls.currentInning}`:''}`; }
async function loadActiveGames(){ const d=await fetchJSON(`https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${todayISO()}&hydrate=linescore,team,game(content(summary))`); const out=[]; for(const dt of d.dates||[]) for(const g of dt.games||[]){ const st=g.status?.abstractGameState, det=g.status?.detailedState||''; if(st==='Live'||/In Progress|Delayed|Warmup/i.test(det)) out.push({gamePk:g.gamePk,label:gameLabel(g),away:g.teams.away.team,home:g.teams.home.team}); } return out; }
function populateGameSelect(gs){ gamesSelect.innerHTML=''; if(gs.length===0){ const o=document.createElement('option'); o.textContent='No active games'; gamesSelect.appendChild(o); gamesSelect.disabled=true; prevBtn.disabled=nextBtn.disabled=true; } else { gs.forEach(g=>{ const o=document.createElement('option'); o.value=g.gamePk; o.textContent=g.label; gamesSelect.appendChild(o); }); gamesSelect.disabled=false; prevBtn.disabled=nextBtn.disabled=false; } }
function setTicker(m){ ticker.textContent=m; }
function tabNum(n){ return (n===undefined||n===null)?'--':String(n); }
function esc(s){ return String(s??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

// Player bios never change during a game, and season stats change slowly,
// so keep them for a while instead of re-downloading every 5 seconds.
const cache = new Map();
async function cached(key, ttlMs, fn){
  const hit = cache.get(key);
  if(hit && Date.now() - hit.t < ttlMs) return hit.v;
  const v = await fn(); cache.set(key, {v, t:Date.now()}); return v;
}
const season = () => new Date().getFullYear();
function fetchSeasonHitting(id){ return cached(`bat${id}`, 120000, async()=>{ const d=await fetchJSON(`https://statsapi.mlb.com/api/v1/people/${id}?hydrate=stats(group=hitting,type=season,season=${season()})`); return d.people?.[0]?.stats?.[0]?.splits?.[0]?.stat||null; }); }
function fetchSeasonPitching(id){ return cached(`pit${id}`, 120000, async()=>{ const d=await fetchJSON(`https://statsapi.mlb.com/api/v1/people/${id}?hydrate=stats(group=pitching,type=season,season=${season()})`); return d.people?.[0]?.stats?.[0]?.splits?.[0]?.stat||null; }); }
function fetchPerson(id){ return cached(`person${id}`, 6*3600000, async()=>{ const d=await fetchJSON(`https://statsapi.mlb.com/api/v1/people/${id}`); return d.people?.[0]||null; }); }
function headshotURL(id){ return `https://img.mlbstatic.com/mlb-photos/image/upload/w_512,q_100/v1/people/${id}/headshot/67/current`; }
function teamLogoURL(id){ return id ? `https://www.mlbstatic.com/team-logos/${id}.svg` : ''; }
function prettyDate(iso){ if(!iso) return '--'; const d=new Date(iso); return d.toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'}); }
function prettyPlace(p){ if(!p) return '--'; const parts=[p.birthCity,p.birthStateProvince,p.birthCountry].filter(Boolean); return parts.length?parts.join(', '):'--'; }
function ordinal(n){ if(!n) return String(n??'--'); const s=['th','st','nd','rd'], v=n%100; return n+(s[(v-20)%10]||s[v]||s[0]); }
function playerFromBoxscore(box,id){ const k=`ID${id}`; return box?.teams?.home?.players?.[k]||box?.teams?.away?.players?.[k]||null; }
function batterTeamName(box,h,a,id){ const k=`ID${id}`; if (box?.teams?.home?.players?.[k]) return h; if (box?.teams?.away?.players?.[k]) return a; return ''; }

// ---------- Fit the card to the screen (portrait or landscape) ----------
const SCREEN_FILL = 0.95;
function fitToScreen(){
  const card = content.querySelector('.card');
  if(!card){ content.style.zoom = 1; content.style.height = ''; return; }
  content.style.zoom = 1;
  content.style.height = '';
  const scale = Math.min(window.innerWidth*SCREEN_FILL/card.offsetWidth, window.innerHeight*SCREEN_FILL/card.offsetHeight);
  content.style.zoom = scale;
  content.style.height = (window.innerHeight/scale) + 'px';
}
let resizeTimer = null;
window.addEventListener('resize', ()=>{ clearTimeout(resizeTimer); resizeTimer = setTimeout(fitToScreen, 150); });

// Images change size once they load; refit then
content.addEventListener('load', e=>{ if(e.target.tagName==='IMG') fitToScreen(); }, true);

// ---------- Show a new page of content ----------
let sliding = false;
function showHtml(html, slide){
  if(html === lastHtml && !slide) return;   // nothing changed: no flicker
  lastHtml = html;
  if(slide && !sliding && content.querySelector('.card')){
    sliding = true;
    const ghost = content.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.setAttribute('aria-hidden','true');
    ghost.classList.remove('slide-in');
    ghost.classList.add('ghost','slide-out');
    content.after(ghost);
    content.innerHTML = html;
    fitToScreen();
    content.classList.remove('slide-in'); void content.offsetWidth; content.classList.add('slide-in');
    setTimeout(()=>{ ghost.remove(); sliding = false; }, 1100);
  } else {
    content.innerHTML = html;
    fitToScreen();
  }
}

// ---------- Render one game ----------
function stat(v,k){ return `<div class="tile"><div class="v">${esc(v ?? '--')}</div><div class="k">${k}</div></div>`; }

async function renderGame(gamePk, slide=false){
  const token = ++renderToken;
  try{
    const data = await fetchLiveFeed(gamePk);
    const teams = data.gameData?.teams || {};
    const awayName = teams?.away?.name || "";
    const homeName = teams?.home?.name || "";
    const cp = data.liveData?.plays?.currentPlay || {};
    const matchup = cp.matchup || {};
    const batter = matchup.batter || {};
    const pitcher = matchup.pitcher || {};
    const box = data.liveData?.boxscore;
    const batterBox = playerFromBoxscore(box, batter.id);
    const pitcherBox = playerFromBoxscore(box, pitcher.id);
    const batterGame = batterBox?.stats?.batting || {};
    const pitcherGame = pitcherBox?.stats?.pitching || {};
    const [batSeason, pitSeason, batterPerson, pitcherPerson] = await Promise.all([
      batter.id ? fetchSeasonHitting(batter.id) : null,
      pitcher.id ? fetchSeasonPitching(pitcher.id) : null,
      batter.id ? fetchPerson(batter.id) : null,
      pitcher.id ? fetchPerson(pitcher.id) : null
    ]);
    if(token !== renderToken) return;   // a newer request already took over

    const bTeam = batter?.id ? batterTeamName(box, homeName, awayName, batter.id) : "";
    const jersey = batterPerson?.primaryNumber || "--";
    let lineupSpot = null;
    const bo = batterBox?.battingOrder; if (bo){ const p=parseInt(String(bo),10); lineupSpot = p ? Math.floor(p/100) : null; }

    // Game header
    const ls = data.liveData?.linescore || {};
    const count = cp.count || {};
    const outs = count.outs ?? ls.outs ?? 0;
    const half = (ls.inningHalf || ls.inningState || '').toLowerCase();
    const arrow = half.startsWith('top') ? '▲' : half.startsWith('bot') ? '▼' : '';
    const inning = ls.currentInning ? `${arrow} ${ordinal(ls.currentInning)}` : (data.gameData?.status?.detailedState || '');
    const tA = teams.away || {}, tH = teams.home || {};
    const runsA = ls.teams?.away?.runs ?? 0, runsH = ls.teams?.home?.runs ?? 0;

    const todayBits = [`<b>${tabNum(batterGame.hits)}-${tabNum(batterGame.atBats)}</b>`];
    if(batterGame.homeRuns) todayBits.push(`${batterGame.homeRuns} HR`);
    if(batterGame.rbi) todayBits.push(`${batterGame.rbi} RBI`);
    if(batterGame.baseOnBalls) todayBits.push(`${batterGame.baseOnBalls} BB`);
    if(batterGame.strikeOuts) todayBits.push(`${batterGame.strikeOuts} K`);

    const meta = [bTeam, `#${jersey}`, lineupSpot ? `Batting ${ordinal(lineupSpot)}` : ''].filter(Boolean).map(esc).join(' · ');
    const delay = delaySecs();
    const delayLabel = delaySel.options[delaySel.selectedIndex]?.text || '';

    const html = `
      <article class="card">
        <header class="game-head">
          <div class="gh-team away">${tA.id?`<img alt="" src="${teamLogoURL(tA.id)}">`:''}<span>${esc(tA.abbreviation || awayName)}</span><span class="score">${runsA}</span></div>
          <div class="gh-mid">
            <div class="gh-inning">${esc(inning)}</div>
            <div class="gh-count"><span class="pill">${count.balls ?? 0}-${count.strikes ?? 0}</span><span class="pill">${outs} Out${outs===1?'':'s'}</span></div>
          </div>
          <div class="gh-team home"><span class="score">${runsH}</span><span>${esc(tH.abbreviation || homeName)}</span>${tH.id?`<img alt="" src="${teamLogoURL(tH.id)}">`:''}</div>
        </header>

        <section class="batter">
          ${batter.id ? `<img class="face" src="${headshotURL(batter.id)}" alt="${esc(batter.fullName || 'Batter')} headshot" onerror="this.style.visibility='hidden'">` : `<div class="face"></div>`}
          <div class="b-info">
            <div class="label">Now Batting</div>
            <div class="b-name">${esc(batter.fullName || "—")}</div>
            <div class="b-meta">${meta}</div>
            <div class="b-today">Today ${todayBits.join(' · ')}</div>
            <div class="tiles">
              ${stat(batSeason?.avg,'AVG')}${stat(batSeason?.homeRuns,'HR')}${stat(batSeason?.rbi,'RBI')}${stat(batSeason?.stolenBases,'SB')}
            </div>
            <div class="b-born">Born ${esc(prettyDate(batterPerson?.birthDate))} · ${esc(prettyPlace(batterPerson))}</div>
          </div>
        </section>

        <div class="divider"></div>

        <section class="pitcher">
          ${pitcher.id ? `<img class="p-face" src="${headshotURL(pitcher.id)}" alt="" onerror="this.style.visibility='hidden'">` : `<div class="p-face"></div>`}
          <div class="p-info">
            <div class="label">Pitching</div>
            <div class="p-name">${esc(pitcher.fullName || "—")}</div>
            <div class="p-born">Born ${esc(prettyDate(pitcherPerson?.birthDate))} · ${esc(prettyPlace(pitcherPerson))}</div>
          </div>
          <div class="tiles">
            ${stat(pitcherGame?.numberOfPitches ?? pitcherGame?.pitchesThrown,'Pitches')}${stat(pitSeason?.era,'ERA')}${stat(pitSeason?.whip,'WHIP')}
          </div>
        </section>

        <div class="delay-note">${delay ? `⏱ Delayed ${esc(delayLabel)} to match the broadcast` : ''}</div>
      </article>`;

    showHtml(html, slide);
    setTicker(`Now batting: ${batter.fullName || "—"}${delay ? ` · delayed ${delayLabel}` : ''}`);
  }catch(err){
    if(token !== renderToken) return;
    console.error(err);
    showHtml(`<div class="empty">Could not load live data for game ${gamePk}. ${esc(err.message)}</div>`, false);
    setTicker(`Error loading game ${gamePk}.`);
  }
}

function selectIndex(i, slide=true){
  if (!state.games.length) return;
  state.idx = (i + state.games.length) % state.games.length;
  const g = state.games[state.idx];
  gamesSelect.value = String(g.gamePk);
  renderGame(g.gamePk, slide);
  startLiveRefresh(g.gamePk);
}

function wireUI(){
  gamesSelect.addEventListener("change", () => {
    const pk = Number(gamesSelect.value);
    const idx = state.games.findIndex(g => g.gamePk === pk);
    if (idx >= 0) selectIndex(idx);
  });
  prevBtn.addEventListener("click", () => selectIndex(state.idx - 1));
  nextBtn.addEventListener("click", () => selectIndex(state.idx + 1));
  refreshBtn.addEventListener("click", async () => {
    const currentPk = state.games[state.idx]?.gamePk;
    const games = await loadActiveGames();
    state.games = games;
    populateGameSelect(games);
    const keepIdx = games.findIndex(g => g.gamePk === currentPk);
    if (keepIdx >= 0) selectIndex(keepIdx, false); else selectIndex(0, false);
  });
  delaySel.addEventListener("change", () => {
    try{ localStorage.setItem('delaySecs', delaySel.value); }catch{}
    const g = state.games[state.idx];
    if(g){ renderGame(g.gamePk); startLiveRefresh(g.gamePk); }
  });
}

// Auto-hide header/footer after inactivity
const topbar = document.querySelector('.topbar');
const bottombar = document.querySelector('.bottombar');
let __hideTimer = null;
function showBars(){ topbar&&topbar.classList.remove('hidden'); bottombar&&bottombar.classList.remove('hidden'); }
function hideBars(){ topbar&&topbar.classList.add('hidden'); bottombar&&bottombar.classList.add('hidden'); }
function scheduleAutoHide(){ showBars(); if(__hideTimer) clearTimeout(__hideTimer); __hideTimer=setTimeout(hideBars,3000); }
['mousemove','mousedown','touchstart','keydown'].forEach(evt => window.addEventListener(evt, scheduleAutoHide, {passive:true}));

async function init(){
  scheduleAutoHide();
  wireUI();
  try{
    const games = await loadActiveGames();
    state.games = games;
    populateGameSelect(games);
    if (games.length > 0) selectIndex(0, false);
    else { showHtml('<div class="empty">No active MLB games right now. Try again later or press Refresh.</div>'); setTicker('No active games.'); }
  }catch(e){ console.error(e); showHtml('<div class="empty">Failed to fetch active games.</div>'); setTicker('Network error.'); }
}
init();
