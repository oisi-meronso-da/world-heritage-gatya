"use strict";
/* 世界遺産ガチャ 本体
   性能方針: 事前インデックス / 図鑑の分割描画 / イベント委譲 /
   メトリクスキャッシュ / 保存デバウンス / タブ遅延描画 */
const REGION_LABEL = {all:"全地域", asia:"アジア", europe:"ヨーロッパ", africa:"アフリカ",
  namerica:"北米・中米", samerica:"南米", oceania:"オセアニア"};
const REGION_KEYS = Object.keys(REGION_LABEL).filter(k=>k!=="all");
const TYPE_LABEL = ["文化","自然","複合"];
const TYPE_ART = ["🏛️","🌿","✨"];
const RARITIES = ["LR","UR","SSR","SR","R","C"];

/* data.js: window.WH_COUNTRIES = [国名...], window.WH_SITES = "名称|国idx|地域|種類code|年|レア度|キーワード" の行配列 */
const SITES = window.WH_SITES.map((row,i)=>{
  const [name,ci,region,tc,year,rarity,key] = row.split("|");
  let h = 0; for(let j=0;j<name.length;j++) h = (h*31 + name.charCodeAt(j)) >>> 0;
  return {id:i, name, country:window.WH_COUNTRIES[Number(ci)], region,
    type:TYPE_LABEL[Number(tc)], typeCode:Number(tc), year:Number(year), rarity,
    key:key||"", hue:h%360,
    search:(name+window.WH_COUNTRIES[Number(ci)]+(key||"")+year).toLowerCase().replace(/[\s・\-ー]/g,"")};
});
const TOTAL = SITES.length;

/* 事前インデックス */
const byRegion = {all:SITES};
const byRegionRarity = {};
const countriesByRegion = {};
for(const r of REGION_KEYS){
  byRegion[r] = SITES.filter(s=>s.region===r);
  countriesByRegion[r] = [...new Set(byRegion[r].map(s=>s.country))];
}
for(const r of ["all",...REGION_KEYS]){
  byRegionRarity[r] = {};
  for(const rar of RARITIES) byRegionRarity[r][rar] = byRegion[r].filter(s=>s.rarity===rar);
}
const regionCounts = Object.fromEntries(Object.entries(byRegion).map(([k,v])=>[k,v.length]));
const rarityCounts = Object.fromEntries(RARITIES.map(r=>[r,byRegionRarity.all[r].length]));
const typeCounts = TYPE_LABEL.map(t=>SITES.filter(s=>s.type===t).length);
const isJapan = s => s.country==="日本" || s.name.startsWith("ル・コルビュジエ");
const japanTotal = SITES.filter(isJapan).length;
const mixedTotal = typeCounts[2];

/* ================= 経済バランス =================
   初期100,000pt / 1回100 / 10連1000 / 100連10000
   初回クイズ全問正解で +100,000pt（1回だけ）
   解禁: 10連は合計20回、100連は合計100回引くと解禁
   稼ぎ方: ①実績 ②クイズ（5問×200=最大1000pt）③出現報酬（引いた遺産の
   レア度で決まる。被りはLvボーナス付き）④調査効率（図鑑が増えるほど
   出現報酬に倍率がかかり、最大×2.2）
   確定枠: 10連=SR以上1枠 / 100連=SSR以上1枠＋SR以上9枠
   天井: 合計500回でLR確定（UR天井250回も併存） */
const COST = {1:100, 10:1000, 100:10000};
const UNLOCK_PULLS = {10:20, 100:100};
const START_POINTS = 100000;
const FIRST_PERFECT_BONUS = 100000;
const QUIZ_QUESTIONS = 5, QUIZ_PER_CORRECT = 200;
const RATES = [["LR",0.001],["UR",0.007],["SSR",0.03],["SR",0.10],["R",0.30],["C",0.562]];
const APPEAR_REWARD = {LR:3000, UR:1000, SSR:300, SR:100, R:30, C:10};
const DUP_REWARD = {LR:1200, UR:400, SSR:120, SR:40, R:12, C:4};
const PITY_UR = 250;  /* UR天井 */
const PITY_LR = 500;  /* LR天井（合計500連で確定） */
const efficiency = unique => 1 + (unique / TOTAL) * 1.2; /* 調査効率 ×1.00〜×2.20 */

/* ================= 実績 ================= */
const ACHIEVEMENTS = [
  {id:"first_pull", icon:"🧭", name:"はじめての調査", desc:"ガチャを1回引く", reward:50, metric:"totalPulls", target:1},
  {id:"pull10", icon:"🗺️", name:"調査10回", desc:"ガチャを合計10回引く", reward:100, metric:"totalPulls", target:10},
  {id:"pull50", icon:"🌏", name:"調査50回", desc:"ガチャを合計50回引く", reward:300, metric:"totalPulls", target:50},
  {id:"pull100", icon:"🌍", name:"調査100回", desc:"ガチャを合計100回引く", reward:500, metric:"totalPulls", target:100},
  {id:"pull300", icon:"🚀", name:"調査300回", desc:"ガチャを合計300回引く", reward:1000, metric:"totalPulls", target:300},
  {id:"pull1000", icon:"🛸", name:"調査1000回", desc:"ガチャを合計1000回引く", reward:2000, metric:"totalPulls", target:1000},
  {id:"pull3000", icon:"🌠", name:"調査3000回", desc:"ガチャを合計3000回引く", reward:5000, metric:"totalPulls", target:3000},
  {id:"collect10", icon:"📖", name:"図鑑10件", desc:"世界遺産を10種類集める", reward:100, metric:"unique", target:10},
  {id:"collect25", icon:"📚", name:"図鑑25件", desc:"世界遺産を25種類集める", reward:250, metric:"unique", target:25},
  {id:"collect50", icon:"🏛️", name:"図鑑50件", desc:"世界遺産を50種類集める", reward:500, metric:"unique", target:50},
  {id:"collect100", icon:"👑", name:"図鑑100件", desc:"世界遺産を100種類集める", reward:1000, metric:"unique", target:100},
  {id:"collect200", icon:"🏺", name:"図鑑200件", desc:"世界遺産を200種類集める", reward:1500, metric:"unique", target:200},
  {id:"collect400", icon:"🗿", name:"図鑑400件", desc:"世界遺産を400種類集める", reward:2500, metric:"unique", target:400},
  {id:"collect700", icon:"🌋", name:"図鑑700件", desc:"世界遺産を700種類集める", reward:4000, metric:"unique", target:700},
  {id:"collect1000", icon:"💎", name:"図鑑1000件", desc:"世界遺産を1000種類集める", reward:6000, metric:"unique", target:1000},
  {id:"collect_all", icon:"🌈", name:"全世界遺産コンプリート", desc:`全${TOTAL}件すべて集める`, reward:10000, metric:"unique", target:TOTAL},
  {id:"first_sr", icon:"💜", name:"SR初獲得", desc:"SR以上の遺産を引く", reward:50, metric:"srOrAbove", target:1},
  {id:"first_ssr", icon:"⭐", name:"SSR初獲得", desc:"SSR以上の遺産を引く", reward:100, metric:"ssrOrAbove", target:1},
  {id:"first_ur", icon:"✨", name:"UR初獲得", desc:"UR以上の遺産を引く", reward:300, metric:"uniqueUR", target:1},
  {id:"first_lr", icon:"🌈", name:"LR降臨", desc:"LRの遺産を引く（0.1%／500回天井）", reward:2000, metric:"uniqueLR", target:1},
  {id:"lr3", icon:"👑", name:"LRコレクター", desc:"LRを3種類集める", reward:5000, metric:"uniqueLR", target:3},
  {id:"lr_all", icon:"💎", name:"LRコンプリート", desc:`LRを全${rarityCounts.LR}種類集める`, reward:20000, metric:"uniqueLR", target:rarityCounts.LR},
  {id:"ur3", icon:"🔮", name:"URコレクター", desc:"UR以上を3種類集める", reward:500, metric:"uniqueUR", target:3},
  {id:"ur10", icon:"🪐", name:"UR10種", desc:"UR以上を10種類集める", reward:1000, metric:"uniqueUR", target:10},
  {id:"ur30", icon:"🌌", name:"UR30種", desc:"UR以上を30種類集める", reward:2500, metric:"uniqueUR", target:30},
  {id:"regions_all", icon:"🧩", name:"全地域制覇", desc:"6地域すべての遺産を集める", reward:300, metric:"regions", target:6},
  {id:"japan10", icon:"🗾", name:"日本の遺産10種", desc:"日本の世界遺産を10種類集める", reward:200, metric:"japanUnique", target:10},
  {id:"japan_all", icon:"🗻", name:"日本の遺産コンプリート", desc:`日本の世界遺産を全${japanTotal}種類集める`, reward:1000, metric:"japanUnique", target:japanTotal},
  {id:"mixed3", icon:"🎭", name:"複合遺産3種", desc:"複合遺産を3種類集める", reward:200, metric:"mixedUnique", target:3},
  {id:"mixed10", icon:"🎪", name:"複合遺産10種", desc:"複合遺産を10種類集める", reward:600, metric:"mixedUnique", target:10},
  {id:"mixed_all", icon:"🏆", name:"複合遺産コンプリート", desc:`複合遺産を全${mixedTotal}種類集める（全てUR以上）`, reward:3000, metric:"mixedUnique", target:mixedTotal},
  {id:"natural10", icon:"🌿", name:"自然遺産10種", desc:"自然遺産を10種類集める", reward:200, metric:"naturalUnique", target:10},
  {id:"natural50", icon:"🦁", name:"自然遺産50種", desc:"自然遺産を50種類集める", reward:800, metric:"naturalUnique", target:50},
  {id:"dup_lv5", icon:"⬆️", name:"Lv.5到達", desc:"同じ遺産を5回引いてLv.5にする", reward:150, metric:"maxCount", target:5},
  {id:"dup_lv10", icon:"🔥", name:"Lv.10到達", desc:"同じ遺産を10回引いてLv.10にする", reward:400, metric:"maxCount", target:10},
  {id:"ten_pull", icon:"🎰", name:"初10連", desc:"10連調査を1回行う", reward:100, metric:"tenPulls", target:1},
  {id:"hundred_pull", icon:"🎆", name:"初100連", desc:"100連調査を1回行う", reward:500, metric:"hundredPulls", target:1},
  {id:"fav5", icon:"⭐", name:"お気に入り5件", desc:"遺産を5件お気に入りにする", reward:50, metric:"favorites", target:5},
  {id:"quiz_first_set", icon:"❓", name:"クイズ初挑戦", desc:"世界遺産クイズを1セット終える", reward:50, metric:"quizSets", target:1},
  {id:"quiz_perfect", icon:"💯", name:"全問正解", desc:"クイズで5問全問正解する", reward:50, metric:"quizPerfect", target:1},
  {id:"quiz_correct10", icon:"✏️", name:"正解10問", desc:"クイズで合計10問正解する", reward:50, metric:"quizCorrect", target:10},
  {id:"quiz_correct50", icon:"🎓", name:"正解50問", desc:"クイズで合計50問正解する", reward:300, metric:"quizCorrect", target:50},
  {id:"quiz_correct100", icon:"🏅", name:"正解100問", desc:"クイズで合計100問正解する", reward:500, metric:"quizCorrect", target:100},
  {id:"quiz_correct300", icon:"🧠", name:"正解300問", desc:"クイズで合計300問正解する", reward:1000, metric:"quizCorrect", target:300},
  {id:"quiz_sets10", icon:"🔁", name:"クイズ10セット", desc:"世界遺産クイズを10セット終える", reward:300, metric:"quizSets", target:10},
  {id:"quiz_sets50", icon:"📝", name:"クイズ50セット", desc:"世界遺産クイズを50セット終える", reward:1000, metric:"quizSets", target:50}
];

/* ================= セーブ ================= */
const SAVE_KEY = "worldHeritageGatyaV2";
function freshState(){
  return {points:START_POINTS, owned:{}, favorites:[], history:[],
    totalPulls:0, tenPulls:0, hundredPulls:0, sinceUR:0, sinceLR:0,
    quizSets:0, quizCorrect:0, quizAnswered:0, quizPerfect:0,
    lifetimeEarned:0, achievements:[], region:"all", v3Bonus:true, v4Bonus:true,
    firstPerfectBonus:false, sound:true};
}
let state = freshState();
let welcomeBonus = 0;
try{
  const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
  if(saved && typeof saved.points === "number"){
    state = Object.assign(freshState(), saved);
    if(!saved.v3Bonus){
      state.sinceLR = state.totalPulls || 0;
      state.v3Bonus = true;
    }
    if(!saved.v4Bonus){
      /* 初期資金100,000pt化に合わせて補填（旧補填10,000ptとの差額） */
      const grant = 90000;
      state.points += grant;
      state.lifetimeEarned += grant;
      state.v4Bonus = true;
      welcomeBonus = grant;
      if((state.quizPerfect||0) > 0 && !state.firstPerfectBonus){
        /* すでに初回全問正解済みの人にもボーナスを後付け */
        state.points += FIRST_PERFECT_BONUS;
        state.lifetimeEarned += FIRST_PERFECT_BONUS;
        state.firstPerfectBonus = true;
        welcomeBonus += FIRST_PERFECT_BONUS;
      }
    }
    if(typeof state.sinceLR !== "number") state.sinceLR = state.totalPulls || 0;
  }
}catch(e){}
let saveTimer = null;
function save(){
  clearTimeout(saveTimer);
  saveTimer = setTimeout(()=>{
    try{ localStorage.setItem(SAVE_KEY, JSON.stringify(state)); }catch(e){}
  }, 200);
}
document.addEventListener("visibilitychange", ()=>{
  if(document.visibilityState === "hidden"){
    clearTimeout(saveTimer);
    try{ localStorage.setItem(SAVE_KEY, JSON.stringify(state)); }catch(e){}
  }
});

/* ================= ユーティリティ ================= */
const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString("ja-JP");
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function shuffle(a){ const x=a.slice(); for(let i=x.length-1;i>0;i--){const j=(Math.random()*(i+1))|0; [x[i],x[j]]=[x[j],x[i]];} return x; }
const pick = a => a[(Math.random()*a.length)|0];
function sample(a,n){
  if(a.length<=n) return shuffle(a);
  const out=[], used=new Set();
  while(out.length<n){ const i=(Math.random()*a.length)|0; if(!used.has(i)){used.add(i); out.push(a[i]);} }
  return out;
}
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* メトリクス（キャッシュ付き） */
let metricsCache = null;
function metrics(){
  if(metricsCache) return metricsCache;
  const ids = Object.keys(state.owned);
  let unique=0, sr=0, ssr=0, ur=0, lr=0, japan=0, mixed=0, natural=0, maxCount=0;
  const regionSet = new Set();
  const regionUnique = {}, rarityUnique = {};
  for(const id of ids){
    const s = SITES[id]; if(!s) continue;
    unique++; regionSet.add(s.region);
    regionUnique[s.region]=(regionUnique[s.region]||0)+1;
    rarityUnique[s.rarity]=(rarityUnique[s.rarity]||0)+1;
    if(s.rarity==="SR"||s.rarity==="SSR"||s.rarity==="UR"||s.rarity==="LR") sr++;
    if(s.rarity==="SSR"||s.rarity==="UR"||s.rarity==="LR") ssr++;
    if(s.rarity==="UR"||s.rarity==="LR") ur++;
    if(s.rarity==="LR") lr++;
    if(isJapan(s)) japan++;
    if(s.typeCode===2) mixed++;
    if(s.typeCode===1) natural++;
    if(state.owned[id]>maxCount) maxCount = state.owned[id];
  }
  metricsCache = {
    totalPulls:state.totalPulls, tenPulls:state.tenPulls, hundredPulls:state.hundredPulls,
    quizSets:state.quizSets, quizCorrect:state.quizCorrect, quizPerfect:state.quizPerfect,
    favorites:state.favorites.length,
    unique, srOrAbove:sr, ssrOrAbove:ssr, uniqueUR:ur, uniqueLR:lr,
    regions:regionSet.size, japanUnique:japan, mixedUnique:mixed,
    naturalUnique:natural, maxCount, regionUnique, rarityUnique
  };
  return metricsCache;
}
function invalidate(){ metricsCache = null; dirty.ach = dirty.dex = true; }

function toast(html){
  const el = document.createElement("div");
  el.className = "toast"; el.innerHTML = html;
  $("toasts").appendChild(el);
  setTimeout(()=>{ el.style.opacity="0"; el.style.transition="opacity .4s";
    setTimeout(()=>el.remove(),450); }, 5200);
}

function checkAchievements(){
  const m = metrics();
  const unlocked = [];
  for(const a of ACHIEVEMENTS){
    if(state.achievements.includes(a.id)) continue;
    if((m[a.metric]||0) >= a.target){
      state.achievements.push(a.id);
      state.points += a.reward;
      state.lifetimeEarned += a.reward;
      unlocked.push(a);
    }
  }
  for(const a of unlocked) toast(`🏆 実績解除「<b>${esc(a.name)}</b>」<br>+${fmt(a.reward)} pt`);
  if(unlocked.length) dirty.ach = true;
  return {list:unlocked, total:unlocked.reduce((s,a)=>s+a.reward,0)};
}

/* ================= 表示 ================= */
const dirty = {ach:true, dex:true};
let currentTab = "gacha";

function renderHeader(){
  const m = metrics();
  $("points").textContent = fmt(state.points);
  $("dexCount").textContent = fmt(m.unique);
  $("dexTotal").textContent = fmt(TOTAL);
  $("logoCount").textContent = fmt(TOTAL);
  $("gachaSub").textContent =
    `全${fmt(TOTAL)}件収録（文化${fmt(typeCounts[0])}・自然${fmt(typeCounts[1])}・複合${fmt(typeCounts[2])}）｜複合遺産は全てUR以上、象徴的な14件は最上位LR！引くたびレア度で出現報酬、被るとLv.UP＆ボーナス！`;
  $("footerCount").textContent =
    `収録数：全${fmt(TOTAL)}件（${RARITIES.map(r=>`${r}:${fmt(rarityCounts[r])}`).join(" / ")}）`;
  $("quizStats").textContent = state.quizSets
    ? `これまで ${state.quizSets} セット・${state.quizCorrect} 問正解（正解率 ${Math.round(state.quizCorrect/Math.max(1,state.quizAnswered)*100)}%）・全問正解 ${state.quizPerfect} 回`
    : "まだクイズに挑戦していないよ。まずは1セット！";
  $("pity").innerHTML =
    `🌈 LR天井まであと <b>${fmt(Math.max(0,PITY_LR-state.sinceLR))}回</b>（合計${PITY_LR}連でLR確定）` +
    `｜UR天井まであと <b>${fmt(Math.max(0,PITY_UR-state.sinceUR))}回</b>` +
    `｜調査効率 <b>×${efficiency(m.unique).toFixed(2)}</b>（図鑑${fmt(m.unique)}件）`;
  renderPullButtons();
}

function renderPullButtons(){
  $("pull1").disabled = pulling || state.points < COST[1];
  for(const times of [10,100]){
    const btn = $("pull"+times);
    const need = UNLOCK_PULLS[times] - state.totalPulls;
    if(need > 0){
      btn.disabled = true;
      btn.innerHTML = `🔒 ${times}連調査<small>合計${UNLOCK_PULLS[times]}回引くと解禁（あと${fmt(need)}回）</small>`;
    }else{
      btn.disabled = pulling || state.points < COST[times];
      btn.innerHTML = times===10
        ? `10連調査する<small>消費：1000 pt（SR以上1枠確定！）</small>`
        : `100連調査する<small>消費：10000 pt（SSR以上1枠＋SR以上9枠確定！）</small>`;
    }
  }
  const box = $("shortage");
  if(state.points < COST[1]){
    box.innerHTML = `資金が足りないよ。あと ${fmt(COST[1]-state.points)} pt、<button data-goto="quiz">クイズで稼ごう</button>`;
  }else if(state.points < COST[10]){
    const sets = Math.ceil((COST[10]-state.points)/(QUIZ_QUESTIONS*QUIZ_PER_CORRECT));
    box.innerHTML = `10連まであと ${fmt(COST[10]-state.points)} pt（クイズ全問正解換算であと ${sets} セット）。<button data-goto="quiz">クイズへ</button>`;
  }else box.textContent = "";
}

function renderRegions(){
  $("regions").innerHTML = Object.keys(REGION_LABEL).map(k=>
    `<button class="region${state.region===k?" active":""}" data-region="${k}">${REGION_LABEL[k]} (${fmt(regionCounts[k])})</button>`
  ).join("");
  $("gachaTitle").textContent = state.region==="all"
    ? "全世界・世界遺産ピックアップ"
    : `${REGION_LABEL[state.region]}・世界遺産ピックアップ`;
  $("rates").innerHTML = RATES.map(([r,rate])=>
    `<span class="rate ${r}">${r} ${(rate*100).toFixed(1)}% (${fmt(byRegionRarity[state.region][r].length)}種)</span>`
  ).join("");
}

/* ================= 写真（Wikipedia） =================
   記事タイトルで一括取得し、取れないものは検索で補う。結果はキャッシュ */
const IMG_CACHE_KEY = "worldHeritageGatyaImgV2";
let imgCache = {};
try{ imgCache = JSON.parse(localStorage.getItem(IMG_CACHE_KEY) || "{}"); }catch(e){}
function saveImgCache(){
  try{ localStorage.setItem(IMG_CACHE_KEY, JSON.stringify(imgCache)); }catch(e){}
}
const isMapImage = url => /map|location|satellite|orthographic|karte|carte/i.test(url);
function imgTitle(site){
  return site.name.split(/[─：:]/)[0].replace(/（[^）]*）/g,"").trim();
}
function imgCandidates(site){
  const base = imgTitle(site);
  const out = [site.name, base];
  const push = t => { t = (t||"").trim(); if(t.length>=2 && !out.includes(t)) out.push(t); };
  push(base.split("と")[0]);
  push(base.split("の")[0]);
  push(base.replace(/^(古代都市|城塞都市|歴史都市|旧市街|聖地|王立|国立)/,""));
  push(base.replace(/(の歴史地区|歴史地区|の旧市街|旧市街|遺跡群|の遺跡|遺跡|国立公園|自然保護区|保護地域|文化景観|の文化的景観)$/,""));
  push(base.split(/[、・]/)[0]);
  return out;
}
function applyImages(){
  document.querySelectorAll("img[data-img]").forEach(img=>{
    const url = imgCache[img.dataset.img];
    if(url && img.getAttribute("src") !== url) img.src = url;
  });
}
async function fetchImageBatch(sites){
  const candBySite = sites.map(imgCandidates);
  const titles = [...new Set(candBySite.flat())];
  const alias = {}, byTitle = {};
  for(let i=0;i<titles.length;i+=50){
    const chunk = titles.slice(i,i+50);
    const url = "https://ja.wikipedia.org/w/api.php?action=query&prop=pageimages" +
      "&format=json&formatversion=2&piprop=thumbnail&pithumbsize=640&redirects=1&origin=*" +
      "&titles=" + encodeURIComponent(chunk.join("|"));
    const data = await (await fetch(url)).json();
    const q = data.query || {};
    for(const n of q.normalized || []) alias[n.from] = n.to;
    for(const r of q.redirects || []) alias[r.from] = r.to;
    for(const page of q.pages || [])
      if(page.thumbnail && page.thumbnail.source && !isMapImage(page.thumbnail.source))
        byTitle[page.title] = page.thumbnail.source;
  }
  sites.forEach((site,i)=>{
    for(const cand of candBySite[i]){
      let t = cand;
      for(let k=0;k<4 && alias[t];k++) t = alias[t];
      if(byTitle[t]){ imgCache[site.id] = byTitle[t]; break; }
    }
  });
}
async function fetchImageBySearch(site){
  const url = "https://ja.wikipedia.org/w/api.php?action=query&generator=search" +
    "&gsrlimit=1&prop=pageimages&format=json&formatversion=2&piprop=thumbnail" +
    "&pithumbsize=640&origin=*&gsrsearch=" + encodeURIComponent(imgTitle(site));
  const data = await (await fetch(url)).json();
  const pages = (data.query && data.query.pages) || [];
  const hit = pages.find(pg=>pg.thumbnail && pg.thumbnail.source &&
    !isMapImage(pg.thumbnail.source));
  imgCache[site.id] = hit ? hit.thumbnail.source : "";
}
async function fetchImageFromArticle(site){
  /* 代表画像が地図等だった場合、記事内の写真から拾う */
  for(const cand of imgCandidates(site).slice(0,3)){
    const url = "https://ja.wikipedia.org/w/api.php?action=query&prop=images" +
      "&format=json&formatversion=2&imlimit=50&redirects=1&origin=*" +
      "&titles=" + encodeURIComponent(cand);
    const data = await (await fetch(url)).json();
    const page = ((data.query||{}).pages||[])[0];
    if(!page || !page.images) continue;
    const file = page.images.map(im=>im.title).find(t=>
      /\.(jpe?g)$/i.test(t) && !isMapImage(t) &&
      !/icon|logo|flag|coat|emblem|symbol|commons|wikidata/i.test(t));
    if(!file) continue;
    const url2 = "https://ja.wikipedia.org/w/api.php?action=query&prop=imageinfo" +
      "&format=json&formatversion=2&iiprop=url&iiurlwidth=640&origin=*" +
      "&titles=" + encodeURIComponent(file);
    const data2 = await (await fetch(url2)).json();
    const pg2 = ((data2.query||{}).pages||[])[0];
    const info = pg2 && pg2.imageinfo && pg2.imageinfo[0];
    if(info && (info.thumburl || info.url)){
      imgCache[site.id] = info.thumburl || info.url;
      return;
    }
  }
}
async function hydrateImages(sites, searchFallback){
  if(typeof fetch !== "function") return;
  applyImages();
  const missing = sites.filter(s=>imgCache[s.id] === undefined);
  if(!missing.length) return;
  try{
    await fetchImageBatch(missing);
    applyImages(); saveImgCache();
    const rest = missing.filter(s=>!imgCache[s.id]).slice(0, searchFallback ? 12 : 30);
    for(let i=0;i<rest.length;i+=6){
      await Promise.all(rest.slice(i,i+6).map(s=>fetchImageBySearch(s).catch(()=>{})));
      applyImages();
    }
    const rest2 = rest.filter(s=>!imgCache[s.id]);
    for(let i=0;i<rest2.length;i+=6){
      await Promise.all(rest2.slice(i,i+6).map(s=>fetchImageFromArticle(s).catch(()=>{})));
      applyImages();
    }
    saveImgCache();
  }catch(e){ /* オフライン等はグラデーション表示のまま */ }
}
const imgTag = (site, cls) =>
  `<img class="${cls}" data-img="${site.id}" alt="" loading="lazy" ` +
  `${imgCache[site.id] ? `src="${esc(imgCache[site.id])}"` : ""} onerror="this.remove()">`;

function cardHTML(site, opts){
  opts = opts || {};
  const count = state.owned[site.id] || 0;
  const locked = opts.locked;
  const fav = state.favorites.includes(site.id);
  const bg = `linear-gradient(135deg,hsl(${site.hue} 62% 34%),hsl(${(site.hue+45)%360} 68% 17%))`;
  return `
  <button class="card ${site.rarity}${locked?" locked":""}" data-site="${site.id}" ${locked?"disabled":""}>
    <div class="card-art" style="background:${bg}">
      ${locked ? "" : imgTag(site,"card-img")}
      <span class="rarity" style="color:var(--${site.rarity.toLowerCase()})">${site.rarity}</span>
      ${opts.isNew ? '<span class="new">NEW!</span>' : ""}
      ${fav && !locked ? '<span class="fav">★</span>' : ""}
      <span aria-hidden="true">${locked ? "❔" : TYPE_ART[site.typeCode]}</span>
      <span class="year">${site.year}年登録</span>
    </div>
    <div class="card-body">
      <div class="card-name">${locked ? "？？？" : esc(site.name)}</div>
      <div class="card-meta">${locked
        ? `${REGION_LABEL[site.region]}・${site.type}遺産`
        : `${esc(site.country)}・${REGION_LABEL[site.region]}・${site.type}遺産`}</div>
      <div class="card-key">${locked ? "引いて図鑑に登録しよう" : esc(site.key || `${site.year}年に登録された${site.type}遺産`)}</div>
      <div class="card-foot">
        <span>${count ? `所持 ×${count}` : "未所持"}</span>
        ${count ? `<span class="lv">Lv.${count}</span>` : ""}
        ${opts.reward ? `<span class="reward">報酬 +${fmt(opts.reward)}pt</span>` : ""}
      </div>
    </div>
  </button>`;
}

function renderHistory(){
  const box = $("historyBox");
  if(!state.history.length){ box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  $("historyRow").innerHTML = state.history.slice(0,30).map(id=>{
    const s = SITES[id]; if(!s) return "";
    return `<button class="chip" data-site="${s.id}"><b style="color:var(--${s.rarity.toLowerCase()})">${s.rarity}</b>${esc(s.name)}</button>`;
  }).join("");
}

function showDetail(site){
  hydrateImages([site], true);
  const count = state.owned[site.id] || 0;
  const fav = state.favorites.includes(site.id);
  const bg = `linear-gradient(135deg,hsl(${site.hue} 62% 34%),hsl(${(site.hue+45)%360} 68% 17%))`;
  $("modalRoot").innerHTML = `
    <div class="modal-bg" id="modalBg">
      <div class="modal" role="dialog" aria-label="${esc(site.name)}">
        <div class="art" style="background:${bg}">${imgTag(site,"modal-img")}<span>${TYPE_ART[site.typeCode]}</span></div>
        <p><b style="color:var(--${site.rarity.toLowerCase()})">${site.rarity}</b> ・ ${site.type}遺産 ・ ${site.year}年登録</p>
        <h3>${esc(site.name)}</h3>
        <p>${esc(site.country)}（${REGION_LABEL[site.region]}）</p>
        ${site.key ? `<p class="key">${esc(site.key)}</p>` : ""}
        <p>所持 ×${count}（Lv.${count}）／出現報酬 +${fmt(APPEAR_REWARD[site.rarity])}pt（調査効率で増える）${count>0 ? `／被りボーナス +${fmt(DUP_REWARD[site.rarity])}pt〜` : ""}</p>
        <div class="row">
          <button class="big-btn ghost" id="favBtn">${fav ? "★ お気に入り解除" : "☆ お気に入りにする"}</button>
          <button class="big-btn blue" id="modalClose">閉じる</button>
        </div>
      </div>
    </div>`;
  $("modalClose").onclick = closeModal;
  $("modalBg").onclick = e => { if(e.target.id==="modalBg") closeModal(); };
  $("favBtn").onclick = ()=>{
    if(state.favorites.includes(site.id))
      state.favorites = state.favorites.filter(id=>id!==site.id);
    else state.favorites.push(site.id);
    invalidate(); save();
    checkAchievements(); save();
    renderHeader();
    if(currentTab==="dex") renderDex(true);
    renderHistory();
    showDetail(site);
  };
}
function closeModal(){ $("modalRoot").innerHTML = ""; }

/* ================= ガチャ ================= */
let pulling = false;
const RARITY_RANK = Object.fromEntries(RARITIES.map((r,i)=>[r,i]));
function rollRarity(region, minRarity){
  const table = minRarity
    ? RATES.filter(([r])=>RARITY_RANK[r] <= RARITY_RANK[minRarity])
    : RATES;
  let total = 0;
  for(const [r,rate] of table) if(byRegionRarity[region][r].length) total += rate;
  let x = Math.random()*total;
  for(const [r,rate] of table){
    if(!byRegionRarity[region][r].length) continue;
    x -= rate; if(x <= 0) return r;
  }
  return "C";
}
function drawOne(region, minRarity, forceRarity){
  const rarity = forceRarity && byRegionRarity[region][forceRarity].length
    ? forceRarity : rollRarity(region, minRarity);
  return pick(byRegionRarity[region][rarity]);
}
const sleep = ms => new Promise(r=>setTimeout(r, reducedMotion ? 0 : ms));

/* ---- 演出（音・振動・粒子） ---- */
let audioCtx = null;
function playNotes(notes, gap=95, type="triangle", vol=0.16){
  if(!state.sound) return;
  try{
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if(audioCtx.state === "suspended") audioCtx.resume();
    const t0 = audioCtx.currentTime;
    notes.forEach((freq,i)=>{
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = type; o.frequency.value = freq;
      const t = t0 + i*gap/1000;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t+0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t+0.42);
      o.connect(g).connect(audioCtx.destination);
      o.start(t); o.stop(t+0.45);
    });
  }catch(e){}
}
function fxSound(times, best){
  const rank = RARITY_RANK[best];
  if(best === "LR") playNotes([523,659,784,1047,1319,1568,2093], 110, "triangle", 0.2);
  else if(best === "UR") playNotes([523,659,784,1047,1568], 100, "triangle", 0.18);
  else if(times === 100) playNotes([392,523,659,784,1047,784,1047,1319], 85);
  else if(times === 10) playNotes(rank<=2 ? [440,554,659,880,1109] : [440,554,659,880], 80);
  else playNotes(rank<=2 ? [523,784,1047] : [523,659], 90);
  if(navigator.vibrate){
    if(best==="LR"||best==="UR") navigator.vibrate([60,40,60,40,160]);
    else if(times===100) navigator.vibrate([40,30,40,30,40,30,120]);
    else if(times===10) navigator.vibrate([30,30,60]);
    else navigator.vibrate(30);
  }
}
const FX_COLORS = {LR:["#ffe45e","#ff4fd8","#3fe0a8","#35a7ff","#ffffff"],
  UR:["#ff4fd8","#c44dff","#ffffff"], SSR:["#ffc93c","#ffe9a8","#ffffff"],
  SR:["#9b6bff","#c4a6ff"], R:["#3fa9f5","#a8d8ff"], C:["#8fa3bf","#d7e2f5"]};
let fxResolve = null, fxTimer = null, fxInterval = null, fxPhase = 0;
function fxWait(ms){
  return new Promise(resolve=>{
    fxResolve = resolve;
    fxTimer = setTimeout(()=>{ if(fxResolve===resolve){ fxResolve=null; resolve(); } }, ms);
  });
}
function closeFx(){
  clearTimeout(fxTimer); clearInterval(fxInterval);
  $("fx").classList.add("hidden");
  document.body.classList.remove("shake");
  fxPhase = 0;
  if(fxResolve){ const r = fxResolve; fxResolve = null; r(); }
}
function fxClicked(){
  /* 回転中は結果へスキップ、結果表示中は閉じる */
  if(fxPhase === 1 && fxResolve){
    clearTimeout(fxTimer);
    const r = fxResolve; fxResolve = null; r();
  }else closeFx();
}
const FX_TEASER = {
  LR:"🌈 伝説の光！！LR降臨の予感…！",
  UR:"✨ 虹色の光！UR級の世界遺産を検知！",
  SSR:"🔥 危険級（SSR）の世界遺産を発見…！",
  SR:"⭐ 黄金の光！SR以上の世界遺産を検知！",
  R:"🔵 青い光…何か見つけたみたい",
  C:"⚪ 静かな光…調査中"
};
async function showFx(times, results, rewardTotal, newCount){
  if(reducedMotion) return;
  const best = RARITIES.find(r=>results.some(x=>x.site.rarity===r));
  /* ---- フェーズ1: 光る球が回る（色でレア度を予告） ---- */
  fxPhase = 1;
  const fxEl = $("fx");
  fxEl.className = `fx fx-${times} best-${best} spinning-phase`;
  const orb = (rarity, delay, size) =>
    `<div class="fx-orb orb-${rarity}" style="animation-delay:${delay}ms;--os:${size}px"></div>`;
  let orbs = "";
  if(times === 1) orbs = `<div class="fx-orbs one">${orb(best,0,150)}</div>`;
  else if(times === 10)
    orbs = `<div class="fx-orbs ten">${results.map((x,i)=>orb(x.site.rarity,i*90,64)).join("")}</div>`;
  else
    orbs = `<div class="fx-orbs hundred">${results.map((x,i)=>orb(x.site.rarity,(i%10)*60,34)).join("")}</div>`;
  $("fxCenter").innerHTML = `
    <div class="fx-beam beam-${best}"></div>
    <div class="fx-kicker">${times===1?"1回調査":times+"連調査"} …遺跡の扉を開封中</div>
    <div class="fx-gate gate-${best}">
      <div class="gate-lintel"><span>◆</span> 世界遺産の扉 <span>◆</span></div>
      <div class="gate-body">
        <div class="gate-light"></div>
        ${orbs}
        <div class="gate-door left"></div>
        <div class="gate-door right"></div>
        <div class="gate-column left"></div>
        <div class="gate-column right"></div>
      </div>
      <div class="gate-steps"></div>
      <div class="gate-skyline" aria-hidden="true">🏯 🕌 🏛️ 🗼 🗽 ⛩️</div>
    </div>
    <div class="fx-teaser teaser-${best}">${FX_TEASER[best]}</div>`;
  $("fxParticles").innerHTML = "";
  playNotes(times===100 ? [196,262,330,392,523,659] : times===10 ? [262,330,392,523] : [330,440,554],
    130, "sine", 0.09);
  if(navigator.vibrate) navigator.vibrate(times===100 ? [30,60,30,60,30] : 25);
  await fxWait(times===100 ? 2900 : times===10 ? 2300 : 1600);
  if(fxPhase === 0) return; /* 閉じられた */
  /* ---- フェーズ2: 結果発表 ---- */
  fxPhase = 2;
  const counts = {};
  for(const x of results) counts[x.site.rarity] = (counts[x.site.rarity]||0)+1;
  const bestSite = results.find(x=>x.site.rarity===best).site;
  const fx = $("fx");
  fx.className = `fx fx-${times} best-${best}`;
  let center = "";
  if(times === 1){
    const x = results[0], site = x.site;
    center = `
      <div class="fx-kicker">1回調査</div>
      ${RARITY_RANK[best]<=2 ? `<div class="fx-banner" style="color:var(--${best.toLowerCase()})">${best}!!</div>` : ""}
      <div class="fx-card ${best}">
        <div class="fx-art" style="background:linear-gradient(135deg,hsl(${site.hue} 62% 34%),hsl(${(site.hue+45)%360} 68% 17%))">
          ${imgTag(site,"fx-img")}
          <span class="fx-rarity" style="color:var(--${best.toLowerCase()})">${best}</span>${TYPE_ART[site.typeCode]}
          ${x.isNew ? '<span class="fx-new">NEW!</span>' : ""}
        </div>
        <div class="fx-name">${esc(site.name)}</div>
        <div class="fx-meta">${esc(site.country)}・${site.type}遺産・${site.year}年登録</div>
        <div class="fx-reward">出現報酬 +${fmt(x.reward)} pt</div>
      </div>`;
  }else if(times === 10){
    center = `
      <div class="fx-kicker">10連調査（SR以上1枠確定）</div>
      <div class="fx-banner" style="color:var(--${best.toLowerCase()})">最高レア ${best}!</div>
      <div class="fx-grid10">${results.map((x,i)=>`
        <div class="fx-mini ${x.site.rarity}" style="animation-delay:${i*160}ms">
          ${imgTag(x.site,"fx-mini-img")}
          <b style="color:var(--${x.site.rarity.toLowerCase()})">${x.site.rarity}</b>
          <span>${TYPE_ART[x.site.typeCode]}</span>
          <small>${esc(x.site.name)}</small>
          ${x.isNew ? '<em>NEW</em>' : ""}
        </div>`).join("")}
      </div>
      <div class="fx-reward">新規 ${newCount}件／出現報酬 合計 +${fmt(rewardTotal)} pt</div>`;
  }else{
    center = `
      <div class="fx-kicker">100連調査（SSR以上1枠＋SR以上9枠確定）</div>
      <div class="fx-count"><span id="fxCount">0</span><small> / 100</small></div>
      <div class="fx-banner" style="color:var(--${best.toLowerCase()})">最高レア ${best}!!</div>
      <div class="fx-bestname">${esc(bestSite.name)}</div>
      <div class="fx-counts">${RARITIES.filter(r=>counts[r]).map(r=>
        `<span style="color:var(--${r.toLowerCase()})">${r} ×${counts[r]}</span>`).join("")}</div>
      <div class="fx-reward">新規 ${newCount}件／出現報酬 合計 +${fmt(rewardTotal)} pt</div>`;
  }
  $("fxCenter").innerHTML = center;
  hydrateImages(results.map(r=>r.site), times<=10);
  const n = times===100 ? 150 : times===10 ? 70 : (RARITY_RANK[best]<=2 ? 60 : 18);
  const colors = FX_COLORS[best];
  $("fxParticles").innerHTML = Array.from({length:n},(_,i)=>{
    const ang = Math.random()*Math.PI*2, dist = 120 + Math.random()*340;
    return `<i style="--x:${Math.cos(ang)*dist}px;--y:${Math.sin(ang)*dist}px;` +
      `--d:${(Math.random()*0.35).toFixed(2)}s;--s:${5+Math.random()*8}px;` +
      `background:${colors[i%colors.length]}"></i>`;
  }).join("");
  if(best==="LR" || best==="UR" || times===100) document.body.classList.add("shake");
  fxSound(times, best);
  if(times === 100){
    let c = 0;
    fxInterval = setInterval(()=>{
      c = Math.min(100, c + 4);
      const el = $("fxCount"); if(el) el.textContent = c;
      if(c >= 100) clearInterval(fxInterval);
    }, 36);
  }
  const duration = times===100 ? 3800 : times===10 ? 3000
    : (RARITY_RANK[best]<=1 ? 2400 : 1500);
  await fxWait(duration);
  closeFx();
}

async function pull(times){
  const cost = COST[times];
  if(pulling || state.points < cost) return;
  if(UNLOCK_PULLS[times] && state.totalPulls < UNLOCK_PULLS[times]) return;
  const pullsBefore = state.totalPulls;
  pulling = true;
  const eff = efficiency(metrics().unique);
  state.points -= cost;
  state.totalPulls += times;
  if(times===10) state.tenPulls++;
  if(times===100) state.hundredPulls++;
  const globe = $("globe");
  globe.className = "globe";
  void globe.offsetWidth;
  globe.classList.add(times===100 ? "spin100" : times===10 ? "spin10" : "spin1");
  renderHeader();

  const drawn = [];
  for(let i=0;i<times;i++){
    const force = state.sinceLR >= PITY_LR-1 ? "LR"
      : state.sinceUR >= PITY_UR-1 ? "UR" : null;
    const minRarity = (times===100 && i===99) ? "SSR"
      : (times>=10 && i%10===9) ? "SR" : null;
    const site = drawOne(state.region, minRarity, force);
    state.sinceLR = site.rarity==="LR" ? 0 : state.sinceLR+1;
    state.sinceUR = (site.rarity==="LR"||site.rarity==="UR") ? 0 : state.sinceUR+1;
    drawn.push(site);
  }
  let rewardTotal = 0, newCount = 0;
  const results = drawn.map(site=>{
    const before = state.owned[site.id] || 0;
    state.owned[site.id] = before + 1;
    let reward = APPEAR_REWARD[site.rarity];
    if(before > 0)
      reward += DUP_REWARD[site.rarity] * (1 + Math.min(before,20)*0.1);
    reward = Math.round(reward * eff);
    rewardTotal += reward;
    if(before===0) newCount++;
    return {site, isNew:before===0, reward};
  });
  state.points += rewardTotal;
  state.lifetimeEarned += rewardTotal;
  state.history = [...drawn.map(s=>s.id), ...state.history].slice(0,100);
  invalidate();
  const ach = checkAchievements();
  save();

  const best = RARITIES.find(r=>results.some(x=>x.site.rarity===r));
  const counts = {};
  for(const x of results) counts[x.site.rarity] = (counts[x.site.rarity]||0)+1;
  const shown = times===100
    ? results.slice().sort((a,b)=>RARITY_RANK[a.site.rarity]-RARITY_RANK[b.site.rarity])
    : results;
  $("results").classList.remove("hidden");
  $("resultSummary").innerHTML =
    `${times}回調査：新規 <b>${newCount}件</b>／最高レア <b style="color:var(--${best.toLowerCase()})">${best}</b>` +
    `（${RARITIES.filter(r=>counts[r]).map(r=>`${r}×${counts[r]}`).join(" ")}）` +
    `<br>出現報酬 +${fmt(rewardTotal)} pt（調査効率 ×${eff.toFixed(2)}）` +
    (ach.total ? `／実績ボーナス +${fmt(ach.total)} pt` : "") +
    `／残り ${fmt(state.points)} pt`;
  $("resultCards").innerHTML = shown.map((r,i)=>
    cardHTML(r.site,{isNew:r.isNew, reward:r.reward})
      .replace('class="card', `style="animation-delay:${Math.min(i,30)*35}ms" class="card`)
  ).join("");
  renderHistory();
  renderHeader();
  hydrateImages(results.map(r=>r.site), times<=10);
  if(currentTab==="ach") renderAchievements();

  await showFx(times, results, rewardTotal, newCount);
  for(const t of [10,100]){
    if(pullsBefore < UNLOCK_PULLS[t] && state.totalPulls >= UNLOCK_PULLS[t])
      toast(`🔓 <b>${t}連調査が解禁されたよ！</b><br>${t===10?"SR以上1枠確定":"SSR以上1枠＋SR以上9枠確定"}だよ`);
  }
  pulling = false;
  renderHeader();
  $("results").scrollIntoView({behavior:reducedMotion?"auto":"smooth", block:"start"});
}

/* ================= クイズ ================= */
let quiz = null;
function quizPool(){
  /* 有名どころ（UR/SSR）＋所持している遺産 */
  const ownedIds = new Set(Object.keys(state.owned).map(Number));
  return SITES.filter(s=>s.rarity==="LR"||s.rarity==="UR"||s.rarity==="SSR"||ownedIds.has(s.id));
}
function distinctNames(list, n){
  const out = [], seen = new Set();
  for(const s of shuffle(list)){
    if(seen.has(s.name)) continue;
    seen.add(s.name); out.push(s.name);
    if(out.length >= n) break;
  }
  return out;
}
function makeQuestion(pool, usedIds){
  let site = pick(pool);
  let guard = 0;
  while(usedIds.has(site.id) && guard++ < 50) site = pick(pool);
  usedIds.add(site.id);
  const kind = pick(["country","country","country","name","name","name",
    "inCountry","inCountry","region","year"]);
  const explain = `${site.name}（${site.country}・${REGION_LABEL[site.region]}・${site.type}遺産・${site.year}年登録）` +
    (site.key ? ` ― ${site.key}` : "");

  if(kind==="country"){
    const others = countriesByRegion[site.region].filter(c=>c!==site.country);
    return {site, explain, q:`「${site.name}」がある国はどこ？`,
      choices:shuffle([site.country, ...sample(others,3)]), answer:site.country};
  }
  if(kind==="name"){
    const others = byRegion[site.region].filter(s=>s.id!==site.id && s.name!==site.name);
    const choices = shuffle([site.name, ...distinctNames(others,3)]);
    return {site, explain,
      q:`ヒント：${site.country}・${site.type}遺産・${site.year}年登録` +
        (site.key ? `・「${site.key}」` : "") + `\n当てはまる世界遺産は？`,
      choices, answer:site.name};
  }
  if(kind==="inCountry"){
    const others = SITES.filter(s=>s.country!==site.country && s.name!==site.name &&
      (s.rarity==="UR"||s.rarity==="SSR"||s.rarity==="SR"));
    const choices = shuffle([site.name, ...distinctNames(others,3)]);
    return {site, explain, q:`次のうち「${site.country}」にある世界遺産は？`,
      choices, answer:site.name};
  }
  if(kind==="region"){
    const others = REGION_KEYS.filter(r=>r!==site.region);
    const choices = shuffle([site.region, ...sample(others,3)]).map(r=>REGION_LABEL[r]);
    return {site, explain, q:`「${site.name}」（${site.country}）はどの地域？`,
      choices, answer:REGION_LABEL[site.region]};
  }
  const offsets = shuffle([-12,-7,-4,-2,2,3,6,11]).slice(0,3);
  const years = [...new Set([site.year, ...offsets.map(o=>site.year+o)])];
  while(years.length<4) years.push(site.year + years.length*5);
  return {site, explain, q:`「${site.name}」（${site.country}）が世界遺産に登録されたのは何年？`,
    choices:shuffle(years).map(y=>`${y}年`), answer:`${site.year}年`};
}

function startQuiz(){
  const pool = quizPool();
  const used = new Set();
  quiz = {questions:Array.from({length:QUIZ_QUESTIONS},()=>makeQuestion(pool,used)),
    index:0, correct:0, answered:false};
  $("quizStart").classList.add("hidden");
  $("quizEnd").classList.add("hidden");
  $("quizPlay").classList.remove("hidden");
  renderQuestion();
}
function renderQuestion(){
  const item = quiz.questions[quiz.index];
  quiz.answered = false;
  $("quizProgressText").textContent = `第${quiz.index+1}問 / ${QUIZ_QUESTIONS}問`;
  $("quizScoreText").textContent = `正解 ${quiz.correct} 問（+${fmt(quiz.correct*QUIZ_PER_CORRECT)} pt）`;
  $("quizBar").style.width = `${quiz.index/QUIZ_QUESTIONS*100}%`;
  $("quizQuestion").innerHTML = esc(item.q).replace(/\n/g,"<br>");
  $("quizFeedback").innerHTML = "";
  $("quizNextBtn").classList.add("hidden");
  $("quizChoices").innerHTML = item.choices.map(c=>
    `<button class="choice" data-choice="${esc(c)}">${esc(c)}</button>`).join("");
}
function answerQuiz(btn){
  if(!quiz || quiz.answered) return;
  quiz.answered = true;
  const item = quiz.questions[quiz.index];
  const ok = btn.dataset.choice === item.answer;
  if(ok) quiz.correct++;
  for(const b of $("quizChoices").children){
    b.disabled = true;
    if(b.dataset.choice === item.answer) b.classList.add("correct");
    else if(b === btn) b.classList.add("wrong");
  }
  $("quizFeedback").innerHTML =
    (ok ? `<span class="ok">正解！ +${QUIZ_PER_CORRECT} pt</span>`
        : `<span class="ng">ざんねん… 正解は「${esc(item.answer)}」</span>`) +
    `<br><b>${esc(item.explain)}</b>`;
  $("quizScoreText").textContent = `正解 ${quiz.correct} 問（+${fmt(quiz.correct*QUIZ_PER_CORRECT)} pt）`;
  $("quizBar").style.width = `${(quiz.index+1)/QUIZ_QUESTIONS*100}%`;
  $("quizNextBtn").textContent = quiz.index+1 >= QUIZ_QUESTIONS ? "結果を見る" : "次の問題へ";
  $("quizNextBtn").classList.remove("hidden");
}
function nextQuestion(){
  if(quiz.index+1 < QUIZ_QUESTIONS){ quiz.index++; renderQuestion(); return; }
  const earned = quiz.correct * QUIZ_PER_CORRECT;
  state.points += earned;
  state.lifetimeEarned += earned;
  state.quizSets++;
  state.quizCorrect += quiz.correct;
  state.quizAnswered += QUIZ_QUESTIONS;
  let firstPerfect = 0;
  if(quiz.correct === QUIZ_QUESTIONS){
    state.quizPerfect++;
    if(!state.firstPerfectBonus){
      state.firstPerfectBonus = true;
      firstPerfect = FIRST_PERFECT_BONUS;
      state.points += firstPerfect;
      state.lifetimeEarned += firstPerfect;
    }
  }
  invalidate();
  const ach = checkAchievements();
  save();
  $("quizPlay").classList.add("hidden");
  $("quizEnd").classList.remove("hidden");
  $("quizEndTitle").textContent =
    quiz.correct===QUIZ_QUESTIONS ? "💯 全問正解！" :
    quiz.correct>=3 ? "🎉 よくできました！" : "📚 おつかれさま！";
  const need = Math.max(0, COST[10] - state.points);
  $("quizEndText").innerHTML =
    `${QUIZ_QUESTIONS}問中 <b>${quiz.correct}問正解</b>で <b>+${fmt(earned)} pt</b>` +
    (firstPerfect ? `<br>🎉 <b>初回全問正解ボーナス +${fmt(firstPerfect)} pt！！</b>` : "") +
    (ach.total ? `、実績ボーナス <b>+${fmt(ach.total)} pt</b>` : "") +
    `。<br>現在の資金は <b>${fmt(state.points)} pt</b>` +
    (need ? `。10連まであと ${fmt(need)} pt（全問正解換算であと ${Math.ceil(need/(QUIZ_QUESTIONS*QUIZ_PER_CORRECT))} セット）`
          : "。10連が引けるよ！");
  quiz = null;
  renderHeader();
}

/* ================= 実績・記録 ================= */
function renderStats(){
  const m = metrics();
  const bar = (label, now, total) => `
    <div class="bar-row"><span>${label}</span>
      <span class="bar"><i style="width:${total?now/total*100:0}%"></i></span>
      <span class="num">${fmt(now)} / ${fmt(total)}</span></div>`;
  $("stats").innerHTML = `
    <div class="stat-box"><h3>地域別コレクション</h3>
      ${REGION_KEYS.map(r=>bar(REGION_LABEL[r], m.regionUnique[r]||0, regionCounts[r])).join("")}
    </div>
    <div class="stat-box"><h3>レア度別コレクション</h3>
      ${RARITIES.map(r=>bar(r, m.rarityUnique[r]||0, rarityCounts[r])).join("")}
    </div>
    <div class="stat-box"><h3>プレイ記録</h3>
      <div class="stat-line"><span>図鑑</span><b>${fmt(m.unique)} / ${fmt(TOTAL)}（${Math.floor(m.unique/TOTAL*100)}%）</b></div>
      <div class="stat-line"><span>総調査回数</span><b>${fmt(state.totalPulls)} 回</b></div>
      <div class="stat-line"><span>クイズ</span><b>${fmt(state.quizSets)} セット・正解率 ${state.quizAnswered?Math.round(state.quizCorrect/state.quizAnswered*100):0}%</b></div>
      <div class="stat-line"><span>累計獲得ポイント</span><b>${fmt(state.lifetimeEarned)} pt</b></div>
      <div class="stat-line"><span>お気に入り</span><b>${fmt(state.favorites.length)} 件</b></div>
      <div class="stat-line"><span>LR天井まで</span><b>あと ${fmt(Math.max(0,PITY_LR-state.sinceLR))} 回</b></div>
      <div class="stat-line"><span>UR天井まで</span><b>あと ${fmt(Math.max(0,PITY_UR-state.sinceUR))} 回</b></div>
      <div class="stat-line"><span>調査効率</span><b>×${efficiency(m.unique).toFixed(2)}</b></div>
    </div>`;
}
function renderAchievements(){
  if(!dirty.ach && $("achGrid").children.length) return;
  dirty.ach = false;
  renderStats();
  const m = metrics();
  $("achSummary").textContent =
    `解除 ${state.achievements.length} / ${ACHIEVEMENTS.length}（合計 ${fmt(ACHIEVEMENTS.reduce((s,a)=>s+a.reward,0))} pt 分）`;
  $("achGrid").innerHTML = ACHIEVEMENTS.map(a=>{
    const done = state.achievements.includes(a.id);
    const now = Math.min(m[a.metric]||0, a.target);
    return `
    <div class="ach${done?" done":""}">
      <div class="ach-icon">${done ? a.icon : "🔒"}</div>
      <div style="flex:1">
        <h3>${esc(a.name)} <span class="reward">+${fmt(a.reward)} pt</span></h3>
        <p>${esc(a.desc)}${done ? "（解除済み）" : ""}</p>
        <div class="bar"><i style="width:${now/a.target*100}%"></i></div>
        <div class="prog">${fmt(now)} / ${fmt(a.target)}</div>
      </div>
    </div>`;
  }).join("");
}

/* ================= 図鑑（分割描画） ================= */
const DEX_PAGE = 72;
let dexList = [], dexShown = 0, dexObserver = null;
function dexFilter(){
  const q = $("dexSearch").value.trim().toLowerCase().replace(/[\s・\-ー]/g,"");
  const region = $("dexRegion").value;
  const rarity = $("dexRarity").value;
  const ownedFilter = $("dexOwned").value;
  const sort = $("dexSort").value;
  const favSet = new Set(state.favorites);
  const base = region ? byRegion[region] : SITES;
  dexList = base.filter(s=>{
    const owned = (state.owned[s.id]||0) > 0;
    if(rarity && s.rarity!==rarity) return false;
    if(ownedFilter==="owned" && !owned) return false;
    if(ownedFilter==="locked" && owned) return false;
    if(ownedFilter==="fav" && !favSet.has(s.id)) return false;
    if(q && !s.search.includes(q)) return false;
    return true;
  });
  const order = {LR:0, UR:1, SSR:2, SR:3, R:4, C:5};
  if(sort==="rarity") dexList.sort((a,b)=>order[a.rarity]-order[b.rarity] || a.year-b.year);
  else if(sort==="year") dexList.sort((a,b)=>a.year-b.year || a.name.localeCompare(b.name,"ja"));
  else if(sort==="name") dexList.sort((a,b)=>a.name.localeCompare(b.name,"ja"));
  else if(sort==="count") dexList.sort((a,b)=>(state.owned[b.id]||0)-(state.owned[a.id]||0));
  dexShown = 0;
  $("dexCards").innerHTML = "";
  const m = metrics();
  $("dexSummary").textContent = `${fmt(m.unique)} / ${fmt(TOTAL)} 種類収集（${Math.floor(m.unique/TOTAL*100)}%）`;
  $("dexFilterCount").textContent = dexList.length
    ? `${fmt(dexList.length)} 件を表示中（スクロールで続きを読み込むよ）`
    : "条件に合う遺産がないよ。";
  dexMore();
}
function dexMore(){
  if(dexShown >= dexList.length) return;
  const next = dexList.slice(dexShown, dexShown+DEX_PAGE);
  dexShown += next.length;
  $("dexCards").insertAdjacentHTML("beforeend",
    next.map(s=>cardHTML(s,{locked:!(state.owned[s.id]>0)})).join(""));
  hydrateImages(next.filter(s=>state.owned[s.id]>0), false);
}
function renderDex(force){
  if(!dirty.dex && !force && dexList.length) return;
  dirty.dex = false;
  dexFilter();
}

/* ================= タブ・イベント（委譲） ================= */
function showTab(name){
  currentTab = name;
  document.querySelectorAll(".tab").forEach(t=>t.classList.toggle("active", t.dataset.tab===name));
  for(const key of ["gacha","quiz","ach","dex"])
    $("panel-"+key).classList.toggle("hidden", key!==name);
  if(name==="ach") renderAchievements();
  if(name==="dex") renderDex();
  window.scrollTo({top:0, behavior:reducedMotion?"auto":"smooth"});
}

document.addEventListener("click", e=>{
  const tab = e.target.closest("[data-tab]");
  if(tab){ showTab(tab.dataset.tab); return; }
  const go = e.target.closest("[data-goto]");
  if(go){ showTab(go.dataset.goto); return; }
  const region = e.target.closest("[data-region]");
  if(region){ state.region = region.dataset.region; save(); renderRegions(); return; }
  const card = e.target.closest("[data-site]");
  if(card && !card.disabled) showDetail(SITES[Number(card.dataset.site)]);
});
$("quizChoices").addEventListener("click", e=>{
  const btn = e.target.closest(".choice");
  if(btn) answerQuiz(btn);
});
$("pull1").onclick = ()=>pull(1);
$("pull10").onclick = ()=>pull(10);
$("pull100").onclick = ()=>pull(100);
$("quizStartBtn").onclick = startQuiz;
$("quizAgainBtn").onclick = startQuiz;
$("quizNextBtn").onclick = nextQuestion;

let searchTimer = null;
$("dexSearch").addEventListener("input", ()=>{
  clearTimeout(searchTimer);
  searchTimer = setTimeout(()=>{ dirty.dex = true; renderDex(); }, 130);
});
for(const id of ["dexRegion","dexRarity","dexOwned","dexSort"])
  $(id).addEventListener("change", ()=>{ dirty.dex = true; renderDex(); });

if("IntersectionObserver" in window){
  dexObserver = new IntersectionObserver(entries=>{
    if(entries.some(en=>en.isIntersecting) && currentTab==="dex") dexMore();
  }, {rootMargin:"600px"});
  dexObserver.observe($("dexSentinel"));
}

/* ================= 引き継ぎ・初期化 ================= */
$("exportBtn").onclick = async ()=>{
  const code = btoa(unescape(encodeURIComponent(JSON.stringify(state))));
  try{
    await navigator.clipboard.writeText(code);
    toast("引き継ぎコードをコピーしたよ。<b>別のブラウザ</b>で読み込めるよ。");
  }catch(e){
    prompt("この引き継ぎコードをコピーしてね", code);
  }
};
$("importBtn").onclick = ()=>{
  const code = prompt("引き継ぎコードを貼り付けてね");
  if(!code) return;
  try{
    const data = JSON.parse(decodeURIComponent(escape(atob(code.trim()))));
    if(typeof data.points !== "number" || typeof data.owned !== "object") throw new Error("bad");
    if(!confirm("今の記録を引き継ぎコードの内容で上書きしますか？")) return;
    state = Object.assign(freshState(), data);
    if(typeof state.sinceLR !== "number") state.sinceLR = state.totalPulls || 0;
    invalidate(); save();
    $("results").classList.add("hidden");
    renderHeader(); renderRegions(); renderHistory();
    if(currentTab==="ach") renderAchievements();
    if(currentTab==="dex") renderDex(true);
    toast("記録を読み込んだよ。おかえり！");
  }catch(e){
    alert("コードが読めなかったよ。コピーが途中で切れていないか確認してね。");
  }
};
$("resetBtn").onclick = ()=>{
  if(!confirm("セーブデータを初期化しますか？図鑑・ポイント・実績がすべて消えます。")) return;
  state = freshState();
  invalidate(); save();
  $("results").classList.add("hidden");
  renderHeader(); renderRegions(); renderHistory();
  toast("セーブデータを初期化しました。初期資金 <b>100,000 pt</b> から再スタート！");
};

/* ================= 初期化 ================= */
$("dexRegion").innerHTML = `<option value="">全地域</option>` +
  REGION_KEYS.map(r=>`<option value="${r}">${REGION_LABEL[r]} (${fmt(regionCounts[r])})</option>`).join("");
$("fx").addEventListener("click", fxClicked);
$("soundBtn").onclick = ()=>{
  state.sound = !state.sound; save();
  $("soundBtn").textContent = state.sound ? "🔊 演出サウンド ON" : "🔇 演出サウンド OFF";
  if(state.sound) playNotes([523,659,784], 80);
};
$("soundBtn").textContent = state.sound ? "🔊 演出サウンド ON" : "🔇 演出サウンド OFF";
renderHeader();
renderRegions();
renderHistory();
if(welcomeBonus){
  save();
  toast(`🎁 アップデート記念に <b>+${fmt(welcomeBonus)} pt</b> プレゼント！<br>初期資金100,000pt化・遺跡の扉演出・写真入りカードになったよ！`);
}

if("serviceWorker" in navigator && location.protocol.startsWith("http")){
  navigator.serviceWorker.register("sw.js").catch(()=>{});
}
