#!/usr/bin/env python3
"""data-parts/part-*.txt（全1273件）を統合し、地域・レア度・キーワードを付けて data.js を生成する。"""
import collections, difflib, hashlib, json, pathlib, re

ROOT = pathlib.Path(__file__).parent

# ---- 読み込みと文字化け修正（実在名称で確認済み） ----
FIXES = {
    "ボル��ー、月の港": "ボルドー、月の港",
    "パナマの植民地時代の地峡横断ルー��": "パナマの植民地時代の地峡横断ルート",
    "ベームスター干拓地（ドゥローフマーケライ・デ・ベ��ムスター）":
        "ベームスター干拓地（ドゥローフマーケライ・デ・ベームスター）",
    "ルクセンブルク市の���市街と要塞": "ルクセンブルク市の旧市街と要塞",
    "ポルト湾：ピアナのカランケ、���ロラッタ湾、スカンドラ保護区":
        "ポルト湾：ピアナのカランケ、ジロラッタ湾、スカンドラ保護区",
    "ガーナ��ベナン湾沿いの城塞群": "ガーナのベナン湾沿いの城塞群",
}
rows = []
for i in range(1, 6):
    for line in (ROOT / f"data-parts/part-{i}.txt").read_text().strip().splitlines():
        name, country, typ, year = line.split("|")
        name = FIXES.get(name, name)
        if typ not in ("文化", "自然", "複合"):
            typ = "文化"  # 北京原人化石出土の周口店遺跡（種類欄の文字化け）
        rows.append([name, country, typ, int(year)])
assert len(rows) == 1273, len(rows)
assert collections.Counter(r[2] for r in rows) == {"文化": 991, "自然": 240, "複合": 42}
assert not any("�" in r[0] for r in rows)

# ---- 地域マッピング ----
REGION_OF = {}
for region, countries in {
    "asia": "アゼルバイジャン アフガニスタン アラブ首長国連邦 アルメニア イエメン イスラエル イラク イラン インド インドネシア ウズベキスタン オマーン カザフスタン カタール カンボジア キルギス サウジアラビア シンガポール シリア ジョージア スリランカ タイ タジキスタン トルクメニスタン トルコ ネパール バーレーン バングラデシュ パキスタン パレスチナ フィリピン ベトナム ミャンマー マレーシア モンゴル ヨルダン ラオス レバノン 中国 北朝鮮 韓国 日本".split(),
    "europe": "アイスランド アイルランド アルバニア アンドラ イギリス イタリア ウクライナ エストニア オランダ オーストリア キプロス ギリシャ クロアチア サンマリノ スイス スウェーデン スペイン スロバキア スロベニア セルビア チェコ デンマーク ドイツ ノルウェー ハンガリー バチカン市国 フィンランド フランス ブルガリア ベラルーシ ベルギー ポルトガル ポーランド マルタ モンテネグロ ラトビア リトアニア ルクセンブルク ルーマニア ロシア 北マケドニア".split(),
    "africa": "アルジェリア アンゴラ ウガンダ エジプト エチオピア エリトリア カメルーン カーボベルデ ガボン ガンビア ガーナ ギニア ギニアビサウ ケニア コモロ コンゴ共和国 コンゴ民主共和国 コートジボワール ザンビア ジンバブエ シエラレオネ セネガル セーシェル タンザニア チャド チュニジア トーゴ ナイジェリア ナミビア ニジェール ブルキナファソ ベナン ボツワナ マダガスカル マラウイ マリ モザンビーク モロッコ モーリシャス モーリタニア リビア ルワンダ レソト スーダン 南アフリカ 南スーダン 中央アフリカ共和国".split(),
    "namerica": "アメリカ合衆国 カナダ メキシコ グアテマラ ベリーズ ホンジュラス エルサルバドル ニカラグア コスタリカ パナマ キューバ ジャマイカ ハイチ ドミニカ共和国 ドミニカ国 バルバドス セントルシア".split(),
    "samerica": "アルゼンチン ウルグアイ エクアドル コロンビア スリナム チリ ブラジル ベネズエラ ペルー ボリビア パラグアイ".split(),
    "oceania": "オーストラリア キリバス ソロモン諸島 ニュージーランド バヌアツ パプアニューギニア パラオ フィジー マーシャル諸島 ミクロネシア連邦".split(),
}.items():
    for c in countries:
        REGION_OF[c] = region
SPECIAL_COUNTRY = {
    "アンティグア・バーブーダ": "namerica",
    "ボスニア・ヘルツェゴビナ": "europe",
    "サントメ・プリンシペ": "africa",
    "セントクリストファー・ネーヴィス": "namerica",
    "エルサレム旧市街": "asia",
}
RUSSIA_ASIA = ["バイカル", "カムチャツカ", "アルタイ", "シホテ", "ウランゲリ",
               "プトラナ", "レナ石柱", "ダウリア", "ウヴス"]

NAME_REGION_OVERRIDE = {
    "マルケサス": "oceania", "ニューカレドニア": "oceania",
    "レユニオン": "africa", "ゴフ島": "africa",
    "キュラソー": "namerica", "イルリサット": "namerica",
    "アーシヴィスイト": "namerica", "グリーンランド": "namerica",
    "ヘンダーソン島": "oceania",
}
def region_of(name, country):
    for k, v in NAME_REGION_OVERRIDE.items():
        if k in name:
            return v
    if country in SPECIAL_COUNTRY:
        return SPECIAL_COUNTRY[country]
    base = re.sub(r"ほか.*$", "", country.split("・")[0])
    region = REGION_OF.get(base)
    assert region, f"unmapped country: {country}"
    if base == "ロシア" and any(k in name for k in RUSSIA_ASIA):
        return "asia"
    if "ウヴス" in name:
        return "asia"
    return region

# ---- 旧198件の有名度・キーワードを引き継ぐ ----
v1 = (ROOT / "index-v1-198.html.bak").read_text()
raw = re.search(r"const RAW = `(.*?)`\.trim\(\);", v1, re.S).group(1).strip()
fame = []
for line in raw.splitlines():
    n, c, _r, _t, rarity, key = line.split("|")
    fame.append({"name": n, "country": c, "rarity": rarity, "key": key})

def norm(s):
    return re.sub(r"[\s・、：:（）()\-─―=＝/／『』「」]", "", s)

COUNTRY_ALIAS = {"アメリカ": "アメリカ合衆国"}
matched = {}   # row index -> fame entry
used_fame = set()
report = []
ALIAS = {
    "張家界": "武陵源",
    "ツィンギー・ド・ベマラハ厳正自然保護区": "アンドレフアナ乾燥林群",
    "ポンペイ遺跡": "ポンペイ、エルコラーノ",
    "故宮（紫禁城）": "北京と瀋陽の故宮",
    "カリー（フレーザー島）": "ガリ",
    "キエフの聖ソフィア大聖堂": "キーウ：聖ソフィア聖堂",
    "ナン・マドール": "ナン・マトール",
    "スイス・アルプス ユングフラウ-アレッチ": "ユングフラウ－アレッチュ",
    "アブ・シンベル神殿": "ヌビアの遺跡群",
    "ポルト歴史地区": "ポルトの歴史地区",
    "ローマ歴史地区": "ローマの歴史地区と教皇領",
}
for f in fame:
    if f["name"] in ALIAS:
        target = ALIAS[f["name"]]
        for idx, (name, *_r) in enumerate(rows):
            if idx not in matched and (name == target or target in name):
                matched[idx] = f
                used_fame.add(f["name"])
                report.append((1.0, f["name"], name, f["rarity"]))
                break
for f in fame:
    if f["name"] in used_fame:
        continue
    fc = COUNTRY_ALIAS.get(f["country"], f["country"])
    best, best_score = None, 0.0
    for idx, (name, country, _t, _y) in enumerate(rows):
        if idx in matched:
            continue
        if fc not in country and country not in fc:
            continue
        a, b = norm(f["name"]), norm(name)
        score = difflib.SequenceMatcher(None, a, b).ratio()
        if a in b or b in a:
            score = max(score, 0.85)
        if score > best_score:
            best, best_score = idx, score
    if best is not None and best_score >= 0.42:
        matched[best] = f
        used_fame.add(f["name"])
        report.append((round(best_score, 2), f["name"], rows[best][0], f["rarity"]))
    else:
        report.append((round(best_score, 2), f["name"], "UNMATCHED", f["rarity"]))

print(f"fame matched {len(matched)}/{len(fame)}")
for score, a, b, r in sorted(report)[:25]:
    print(f"  {score} {a} -> {b} [{r}]")

# ---- レア度割り当て ----
QUOTA = {"UR": 71, "SSR": 95, "SR": 230, "R": 377, "C": 500}
assert sum(QUOTA.values()) == 1273
rarity = [None] * len(rows)
keyword = [""] * len(rows)
for idx, (name, country, typ, year) in enumerate(rows):
    if typ == "複合":
        rarity[idx] = "UR"          # 複合遺産は全てUR（画像の仕様）
for idx, f in matched.items():
    keyword[idx] = f["key"]
    if rarity[idx] is None:
        rarity[idx] = f["rarity"]
# UR枠を71まで有名どころで補充
PROMOTE_UR = ["ヴェネツィアとその潟", "シドニーのオペラハウス", "自由の女神像",
              "アントニ・ガウディの作品群", "姫路城", "厳島神社", "広島平和記念碑",
              "飛鳥・藤原の宮都", "セレンゲティ国立公園", "ハ・ロン湾",
              "ボロブドゥールの仏教寺院群", "イスタンブルの歴史地区",
              "モスクワのクレムリンと赤の広場"]
for target in PROMOTE_UR:
    for idx, (name, *_rest) in enumerate(rows):
        if target in name and rarity[idx] != "UR":
            rarity[idx] = "UR"
            break
counts = collections.Counter(r for r in rarity if r)
print("after fame+mixed+promote:", dict(counts), "unassigned:", rarity.count(None))

# 残りは「登録が古いほど有名」＋安定ハッシュのゆらぎで上位から割り当て
def score(idx):
    name, country, typ, year = rows[idx]
    h = int(hashlib.md5(name.encode()).hexdigest()[:6], 16) / 0xFFFFFF
    return (2027 - year) + h * 18 + (6 if typ == "自然" else 0)

rest = sorted((i for i in range(len(rows)) if rarity[i] is None),
              key=score, reverse=True)
for rar in ["UR", "SSR", "SR", "R", "C"]:
    need = QUOTA[rar] - counts.get(rar, 0)
    assert need >= 0, (rar, need)
    for idx in rest[:need]:
        rarity[idx] = rar
    rest = rest[need:]
assert not rest and all(rarity)

# 地域ごとのSSR/SR最低数を確保（オセアニア等で確定枠が偏らないように入替）
regions_tmp = [region_of(name, country) for name, country, _t, _y in rows]
def balance(region, rar, minimum, demote_from):
    while sum(1 for i in range(len(rows))
              if regions_tmp[i] == region and rarity[i] == rar) < minimum:
        order = {"UR":0,"SSR":1,"SR":2,"R":3,"C":4}
        cand = max((i for i in range(len(rows))
                    if regions_tmp[i] == region and order[rarity[i]] > order[rar]
                    and i not in matched),
                   key=score)
        donor = min((i for i in range(len(rows))
                     if regions_tmp[i] in demote_from and rarity[i] == rar
                     and i not in matched),
                    key=score)
        rarity[donor] = rarity[cand]
        rarity[cand] = rar
balance("oceania", "SSR", 5, ("europe", "asia", "africa"))
balance("oceania", "SR", 10, ("europe", "asia"))
balance("samerica", "SSR", 7, ("europe", "asia", "africa"))
# LR: URの中でも特に象徴的な14件を最上位レアに
PROMOTE_LR = ["富士山", "万里の長城", "メンフィスのピラミッド地帯", "マチュ・ピチュ",
              "タージ・マハル", "アンコールの遺跡群", "隊商都市ペトラ",
              "ローマの歴史地区と教皇領", "モン・サン・ミシェルとその湾",
              "ガラパゴス諸島", "ヴェネツィアとその潟", "アテネのアクロポリス",
              "グランド・キャニオン国立公園", "グレート・バリア・リーフ"]
for target in PROMOTE_LR:
    hits = [i for i, (name, *_r) in enumerate(rows) if target in name]
    assert len(hits) == 1 and rarity[hits[0]] == "UR", (target, hits)
    rarity[hits[0]] = "LR"
print("final rarity:", dict(collections.Counter(rarity)))
print("LR list:", [rows[i][0] for i in range(len(rows)) if rarity[i] == "LR"])

regions = [region_of(name, country) for name, country, _t, _y in rows]
print("regions:", dict(collections.Counter(regions)))
for region in ["asia", "europe", "africa", "namerica", "samerica", "oceania"]:
    c = collections.Counter(rarity[i] for i in range(len(rows)) if regions[i] == region)
    print(f"  {region}: {dict(c)}")
print("UR list:")
for i, (name, country, typ, year) in enumerate(rows):
    if rarity[i] == "UR":
        print(f"  {name}（{country}・{typ}・{year}）")

# ---- data.js 出力 ----
countries = sorted(set(r[1] for r in rows))
cidx = {c: i for i, c in enumerate(countries)}
type_code = {"文化": 0, "自然": 1, "複合": 2}
out_rows = [
    f"{name}|{cidx[country]}|{regions[i]}|{type_code[typ]}|{year}|{rarity[i]}|{keyword[i]}"
    for i, (name, country, typ, year) in enumerate(rows)
]
assert not any(r.count("|") != 6 for r in out_rows)
js = ("/* 世界遺産 全1273件データ（名称・国・種類・登録年はユネスコ世界遺産リストに基づく一覧を参考）\n"
      "   行形式: 名称|国index|地域|種類code(0文化 1自然 2複合)|登録年|レア度|キーワード */\n"
      f"window.WH_COUNTRIES={json.dumps(countries, ensure_ascii=False)};\n"
      f"window.WH_SITES={json.dumps(out_rows, ensure_ascii=False)};\n")
(ROOT / "data.js").write_text(js)
print(f"data.js {len(js.encode())} bytes, countries {len(countries)}")
