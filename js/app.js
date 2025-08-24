// MLB Now Batting – v8: pitcher info right-aligned by badges; no OBP/SLG
const $ = sel => document.querySelector(sel);

const gamesSelect = $("#gamesSelect");
const prevBtn = $("#prev");
const nextBtn = $("#next");
const refreshBtn = $("#refresh");
const content = $("#content");
const ticker = $("#ticker");

let state = { games: [], idx: 0 };
let liveTimer = null;
const LIVE_REFRESH_MS = 10000; // auto-refresh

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
async function fetchSeasonHitting(id){ const y=new Date().getFullYear(); const d=await fetchJSON(`https://statsapi.mlb.com/api/v1/people/${id}?hydrate=stats(group=hitting,type=season,season=${y})`); return d.people?.[0]?.stats?.[0]?.splits?.[0]?.stat||null; }
async function fetchSeasonPitching(id){ const y=new Date().getFullYear(); const d=await fetchJSON(`https://statsapi.mlb.com/api/v1/people/${id}?hydrate=stats(group=pitching,type=season,season=${y})`); return d.people?.[0]?.stats?.[0]?.splits?.[0]?.stat||null; }
async function fetchPerson(id){ const d=await fetchJSON(`https://statsapi.mlb.com/api/v1/people/${id}`); return d.people?.[0]||null; }
function headshotURL(id){ return `https://img.mlbstatic.com/mlb-photos/image/upload/w_512,q_100/v1/people/${id}/headshot/67/current`; }
function prettyDate(iso){ if(!iso) return '--'; const d=new Date(iso); return d.toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'}); }
function prettyPlace(p){ if(!p) return '--'; const parts=[p.birthCity,p.birthStateProvince,p.birthCountry].filter(Boolean); return parts.length?parts.join(', '):'--'; }
function ordinal(n){ if(!n) return String(n??'--'); const s=['th','st','nd','rd'], v=n%100; return n+(s[(v-20)%10]||s[v]||s[0]); }
function playerFromBoxscore(box,id){ const k=`ID${id}`; return box?.teams?.home?.players?.[k]||box?.teams?.away?.players?.[k]||null; }
function batterTeamName(box,h,a,id){ const k=`ID${id}`; if (box?.teams?.home?.players?.[k]) return h; if (box?.teams?.away?.players?.[k]) return a; return ''; }

async function renderGame(gamePk){
  setTicker(`Game ${gamePk} – updating…`);
  try{
    const liveURL = `https://statsapi.mlb.com/api/v1.1/game/${gamePk}/feed/live`;
    const data = await fetchJSON(liveURL);
    const teams = data.gameData?.teams || {};
    const awayName = teams?.away?.name || "";
    const homeName = teams?.home?.name || "";
    const cp = data.liveData?.plays?.currentPlay || {};
    const matchup = cp.matchup || {};
    const batter = matchup.batter || {};
    const pitcher = matchup.pitcher || {};
    const batterBox = playerFromBoxscore(data.liveData?.boxscore, batter.id);
    const pitcherBox = playerFromBoxscore(data.liveData?.boxscore, pitcher.id);
    const batterGame = batterBox?.stats?.batting || {};
    const pitcherGame = pitcherBox?.stats?.pitching || {};
    const [batSeason, pitSeason, batterPerson, pitcherPerson] = await Promise.all([
      batter.id ? fetchSeasonHitting(batter.id) : null,
      pitcher.id ? fetchSeasonPitching(pitcher.id) : null,
      batter.id ? fetchPerson(batter.id) : null,
      pitcher.id ? fetchPerson(pitcher.id) : null
    ]);
    const bTeam = batter?.id ? batterTeamName(data.liveData?.boxscore, homeName, awayName, batter.id) : "";
    const jersey = batterPerson?.primaryNumber || "--";
    let lineupSpot = null;
    const bo = batterBox?.battingOrder; if (bo){ const p=parseInt(String(bo),10); lineupSpot = p ? Math.floor(p/100) : null; }

    content.innerHTML = `
      <div class="grid">
        <div class="batter">
          <div class="title">Now Batting</div>
          <div class="name">${batter.fullName || "—"}</div>
          <div class="line">Today: ${tabNum(batterGame.hits)}-${tabNum(batterGame.atBats)}${batterGame.homeRuns?`, HR:${batterGame.homeRuns}`:""}${batterGame.rbi?`, RBI:${batterGame.rbi}`:""}${batterGame.baseOnBalls?`, BB:${batterGame.baseOnBalls}`:""}${batterGame.strikeOuts?`, K:${batterGame.strikeOuts}`:""}</div>
          <div class="split">Season AVG: ${batSeason?.avg ?? "--"} · HR:${batSeason?.homeRuns ?? "--"} · RBI:${batSeason?.rbi ?? "--"} · SB:${batSeason?.stolenBases ?? "--"}</div>
          <div class="sep"></div>
          <div class="profile">
            <img class="face" src="${batter?.id ? headshotURL(batter.id) : ''}" alt="${batter.fullName || 'Batter'} headshot" onerror="this.style.display='none'"/>
            <div class="bio">
              <div class="name">${batter.fullName || "—"}</div>
              <div class="metaTeam">${bTeam ? (bTeam + " • #" + jersey + (lineupSpot?(" • Batting " + ordinal(lineupSpot)):"")) : ("#" + jersey + (lineupSpot?(" • Batting " + ordinal(lineupSpot)):""))}</div>
              <div class="sub">Born: ${prettyDate(batterPerson?.birthDate)} — ${prettyPlace(batterPerson)}</div>
            </div>
          </div>
        </div>
      </div>
      <div class="sep"></div>
      <div class="pitcher">
        <div></div> <!-- spacer to push content right -->
        <div class="pright">
          <div class="pinfo">
            <div class="name">Pitching: ${pitcher.fullName || "—"}</div>
            <div class="sub">Born: ${prettyDate(pitcherPerson?.birthDate)} — ${prettyPlace(pitcherPerson)}</div>
          </div>
          <div class="pstats">
            <span class="badge">Pitches: ${pitcherGame?.numberOfPitches ?? pitcherGame?.pitchesThrown ?? "--"}</span>
            <span class="badge">Season ERA: ${pitSeason?.era ?? "--"}</span>
            <span class="badge">WHIP: ${pitSeason?.whip ?? "--"}</span>
          </div>
        </div>
      </div>
    `;
    setTicker(`Now batting: ${batter.fullName || "—"}`);
  }catch(err){
    console.error(err);
    content.innerHTML = `<div class="empty">Could not load live data for game ${gamePk}. ${err.message}</div>`;
    setTicker(`Error loading game ${gamePk}.`);
  }
}

function selectIndex(i){
  if (!state.games.length) return;
  state.idx = (i + state.games.length) % state.games.length;
  const g = state.games[state.idx];
  gamesSelect.value = String(g.gamePk);
  renderGame(g.gamePk);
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
    if (keepIdx >= 0) selectIndex(keepIdx); else selectIndex(0);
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
    if (games.length > 0) selectIndex(0);
    else { content.innerHTML='<div class="empty">No active MLB games right now. Try again later or press Refresh.</div>'; setTicker('No active games.'); }
  }catch(e){ console.error(e); content.innerHTML='<div class="empty">Failed to fetch active games.</div>'; setTicker('Network error.'); }
}
init();
