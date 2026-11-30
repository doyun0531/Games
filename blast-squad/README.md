# Blast Squad

A 3v3 hero brawler for phones in the style of the popular mobile arena brawlers. Pick a brawler,
grab gems, kick the ball into the goal or be the last one standing. You play with and against
AI players built to move, aim and make mistakes like people do. A friend's phone can join you
online with a room code. It is a single HTML file: no downloads and no ads. An optional account
keeps your progress in the cloud, so you can continue on another device.

![icon](icons/icon-192.png)

## Play it on your phone

### Option A: install it like an app (recommended, works offline)

1. Turn on GitHub Pages for this repository: **Settings → Pages → Build and deployment →
   Source: "Deploy from a branch"**, pick the branch that holds this game and the
   `/ (root)` folder, then **Save**.
2. After a minute the game is live at `https://<your-user>.github.io/<repo>/blast-squad/`.
3. Open that link on your phone:
   - **Android (Chrome):** menu ⋮ → **Install app** / **Add to Home screen**.
   - **iPhone (Safari):** **Share → Add to Home Screen**.
4. Launch it from the home-screen icon. It opens full screen in landscape and keeps working
   with no connection. A service worker caches everything on first launch.

### Option B: just download the file

`index.html` is completely self-contained: all code, graphics and sound are generated in the
file. Download it and open it in a mobile browser. Progress is saved in the browser.

> Hold the phone sideways. The game is played in landscape, like the original.

## Controls

| Touch | Keyboard + mouse | Gamepad | Action |
| --- | --- | --- | --- |
| Drag on the left side | WASD / arrows | Left stick | Move (a floating joystick) |
| Tap the red button | F, or left click | R1 / RT | Attack, auto-aimed at the nearest enemy you can see |
| Drag the red button, release | Mouse aim + left click | Right stick + R1 | Aimed attack. Drag back to the centre to cancel |
| Yellow button (when charged) | Right click / Space | L1 / LT | Super. Tap to auto-aim, drag to aim |
| Small button | Q / E | A | Gadget (3 per match, from power 7) |
| Speech bubble | T, then 1-8 / Shift+1-5 | Y | Quick chat and emotes |

Holding the ball in Blast Ball, the attack button **kicks** (a tap kicks at the goal) and the
super button **passes**, lobbing the ball over walls. The buttons are big, as on the original's
phone layout; Settings has a left-handed layout and the button size (S to XL).

## Modes

| Mode | Players | How to win |
| --- | --- | --- |
| **Gem Rush** | 3v3 | A mine spawns a gem every 7 s (not while 15 lie around). Hold 10+ gems as a team, and more than the enemy, for a 15 s countdown. Dying drops your gems; respawn in 5 s. |
| **Showdown** | 10, every player for themselves | Break boxes for power cubes (+400 health and +10% damage each). A fallen player drops 1 cube plus a third of theirs (at most 5). The poison gas takes 20% of max health a second (more the longer you stay) and halves healing. Last one standing wins; placement decides the trophies. |
| **Blast Ball** | 3v3 | First to 2 goals. Pick the ball up by touching it, kick it or pass it. Tied after 2:30, sudden-death overtime with the walls removed. Respawn in 7 s, inside your own goal. |
| **Knockout** | 3v3 | Best of 3 rounds with no respawns. Poison closes in if a round drags on. |
| **Bounty** | 3v3 | Everyone wears stars (2, up to 7 for a hot streak). Take someone down to score their stars. First to 20 stars, or the most after 2 minutes, wins. Respawn in 3 s. |

There are 11 maps, at least 2 per mode. The event list has one slot per mode (5 slots), so every
mode can always be played; each slot's map changes every 4 hours, the slots at different times.

## Brawlers

15 brawlers from Starting to Legendary rarity. Each one copies a brawler of the original game
under our own name and look: health, movement speed, damage, range, reload, super charge per
hit, gadgets with their cooldowns and star powers use the original's numbers at power 1, as of
its September 2026 balance update (when every brawler got faster: 750 normal, 800 fast, 855 very
fast). Power levels add 10% health and damage each, as in the original.

| Brawler | Rarity | Copies | Plays like |
| --- | --- | --- | --- |
| Nova | Starting | Shelly | Shotgun; super knocks back and breaks walls |
| Dax | Rare | Colt | Gunslinger with long bursts |
| Brick | Rare | El Primo | Tank who punches and leaps in |
| Bramble | Rare | Nita | Shockwave plus a pet bear |
| Melody | Rare | Poco | Healer with a very wide sound wave |
| Sizzle | Rare | Barley | Burning puddles over walls |
| Pip | Super Rare | Dynamike | Dynamite thrower that lobs over walls |
| Gizmo | Super Rare | Jessie | Bouncing orbs and a rapid-fire turret |
| Volt | Super Rare | Rico | Bolts that ricochet off walls |
| Hawk | Epic | Piper | Sniper (harder hits from further away) who escapes by leaping |
| Frost | Epic | Gale | Snowball fan and a push-back wind |
| Shade | Mythic | Mortis | Dashing assassin; the lunge grows after a rest; life-stealing bats |
| Zip | Mythic | Max | Fast skirmisher with a team speed boost |
| Specter | Legendary | Leon | Blades that hit harder up close, and invisibility |
| Thorn | Legendary | Spike | Cactus balls that burst into spikes, and a spike field |

Each has 3 ammo bars, a super charged by hitting enemies, a choice of gadgets from power 7 and
star powers from power 9 (two of each for most brawlers, as in the original; a few that need
systems this game doesn't have are left out, and so are hypercharges). Health regenerates 13% a
second after 3 seconds out of combat.

## AI players that play like people

Offline, every teammate and opponent is an AI. They are built from a model of a human player
rather than a script with perfect information:

- **Perception.** An AI only knows what its own phone screen would show:
  - bushes hide enemies
  - nothing outside the screen is known: teammates and the ball that leave the screen are
    remembered where they were last seen
  - unseen shots are heard only roughly, and where a lobbed bomb will land is judged from its
    shadow, roughly at first
  - it guesses movement from what it saw, without reading speeds from the game
- **Reactions** follow a human distribution. Beginners take about 0.37 s and experts about
  0.23 s, never under 0.13 s.
- **Thumbs.** The move stick turns at a limited speed and jukes sideways in fights; how much each
  AI jukes is personal. Aiming is a quick flick that overshoots a little; the aim's own error is
  corrected only after a moment, so it misses more at long range or under pressure. A dodge
  starts after a reaction and a moment to pick a side, and sometimes misjudges the shot. A bar of
  ammo that just refilled is noticed a beat later, not on the exact frame. A burning puddle that
  lands on it is also noticed only after a reaction. It shoots down a pet chasing it or a turret in
  reach before the brawler behind it, and uses whichever gadget it brought when it fits.
  Beginners mostly tap auto-aim.
- **Decisions.** Each AI weighs options such as hold the lane, fight, retreat to heal, grab
  gems, carry or clear the ball, farm power cubes, ambush from a bush or dodge the poison. It
  sticks to a plan unless something clearly better comes up, instead of flickering between them.
  Each AI has its own aggression, patience, greed, teamwork and tilt, and makes human mistakes
  (beginners more often: overextending, chasing, forgetting the objective).
- **Teamwork** happens through the same quick-chat pins you use. They arrive a little late and
  are followed according to each AI's teamwork.
- **Skill follows trophies.** Low trophies meet beginner-like players and high trophies meet
  sharp ones. AI players have human-style names and pick brawlers that suit the map.

`tools/ai-test.cjs` checks these behaviours against human ranges:
- reaction times, hit rates, stick movement and idle time
- retreat timing and super timing
- that no AI ever gets stuck
- that better players win more often

During your own matches, `window.__BS.telemetry()` in the browser console measures you the same
way.

## Progression

- **Trophies per brawler.** Gentler than the original's tables, which stopped an average player
  around 750 trophies. In 3v3 (where a loss at 1,200 cost four wins) the win rate needed to hold
  steady goes from 33% at 400 trophies to 50% at 1,000 and 57% from 1,200 on. Showdown pays by
  placement; averaged over the ten places a brawler gains +1.4 at 700 and +0.2 at 1,000 and loses
  -0.6 from 1,200 on (the original: -4.5).
- **3v3 trophies follow how you played.** Your performance score (kills, damage, healing, gems,
  goals, bounty stars, minus deaths; the score that picks the star player) is compared with your
  teammates'. Takedowns and deaths weigh most in Knockout (+8 / -3) and Bounty (+5 / -2). Each
  score is partly measured against what that brawler usually scores in that mode (about half the
  gap, so tanks and assassins are not judged like throwers, yet more takedowns still show). The
  result screen shows the figure ("Your play: 1.3x team avg"). Well ahead of your team: a win pays
  a quarter more (1.4x the team average) or a half more (1.8x), and a loss costs a half (1.4x) or a quarter (1.1x) less. Well
  behind it: a win pays a half (under 0.5x) or a quarter (under 0.8x) less. A loss never costs more
  than the table, the adjustment never applies to a player who left, and the result screen
  says when it did ("Great game: -2 instead of -5"). In bot matches about 14% of wins pay more and
  30% less (on average a win pays 94% of the table), and 39% of losses cost less (86% on average);
  tanks and assassins are judged somewhat more strictly than throwers and healers
  (`tools/perf-norm.cjs`).
- **Star player count** on the lobby profile and on each brawler's screen.
- **Faster start.** The original's slow climb to 1,000 trophies is sped up. Below 1,000 total
  trophies, wins pay triple, and a brawler under 100 trophies never loses any. That takes about
  60-80 matches instead of hundreds. Above 1,000 the table above applies as it is.
- **Trophy Road** up to 30,000 total trophies. Brawler unlocks and resources, denser below
  1,000; past 10,000 a step every 500 with larger rewards and a legendary drop every 2,500.
- **Power levels 1-11** cost coins and power points (original costs). Gadgets unlock at 7 and
  star powers at 9.
- **Free pass.** 100 tiers fed by match XP and quests (tiers 51-100 pay about twice as much, with
  legendary drops at 50, 75 and 100), then a bonus drop every 1,000 XP.
- **Starr-style drops.** Reward rolls that can upgrade in rarity, from the first 5 wins each
  day, the road and the pass.
- **Daily quests and a shop** with daily offers.

## Friendly battle (online)

From **Friends**, one phone taps **Create room** and gets a room code. The other types the code
and taps **Join**. The host picks the mode and whether you play on the same team or against each
other. Every other slot is filled by AI players. Friendly battles don't change trophies.

How it works:
- The two phones connect directly to each other (WebRTC). A free public
  [PeerJS](https://peerjs.com/) signaling server only introduces them using the room code.
- The host's phone runs the match. The other phone predicts its own brawler's movement so the
  controls feel immediate, and shows everyone else slightly in the past to keep them smooth.
- If your friend drops out for a moment, an AI holds their brawler until they are back.
- You can use your own signaling server: run
  [peerjs-server](https://github.com/peers/peerjs-server) and add `?signal=your.server:9000` to
  the URL on both phones.
- If the connection fails, both phones may be behind strict mobile-carrier networks. Moving one
  or both to Wi-Fi usually fixes it.

## Accounts and cloud save

Progress is always saved in the browser. With an account (**Settings → Account**) it is also saved
online: log in with the same ID on another phone, tablet or computer and you continue from the same
trophies, brawlers and coins.

- **Create account** keeps the progress already on the device. An ID is 3-20 letters or digits,
  the password 6 or more characters. A forgotten password cannot be reset.
- The save uploads a moment after every match, purchase or reward, and when you leave the game.
  Coming back to the game downloads anything newer.
- Two devices can't overwrite each other: every upload names the cloud version it was based on. If
  both have new progress (one played offline), the game shows the two saves and you pick one.
- Sound, graphics and button settings stay with each device. Logging out leaves the device with a
  fresh guest save; the progress stays with the account.

### One-time setup by the site owner (free, about 5 minutes)

A static page can't store accounts by itself, so the game uses a free
[Supabase](https://supabase.com/) project (through its REST API; no SDK is loaded). Until one is
connected, the Account screen says accounts are not set up and the game works as before.

1. Sign up at supabase.com (email or GitHub) and create a **New project** (any name, any region;
   the database password it asks for is not used by the game).
2. Open **SQL Editor → New query**, paste the whole of `tools/supabase-setup.sql` and press
   **Run**. It creates two tables and the five functions the game calls. Passwords are stored as
   bcrypt hashes and the tables themselves are closed to the public key.
3. Copy two values from **Project Settings**: the **Project URL** (`https://xxxx.supabase.co`,
   under Data API) and the **Publishable key** (`sb_publishable_...`, under API Keys) into
   `CLOUD_CONFIG` at the top of `src/js/18-savecloud.js`, run `node blast-squad/build.mjs` and
   commit. Both values are meant to be public; never put the *secret* key in the game.

A free Supabase project is paused after about a week without any use; open the dashboard and
press **Restore** if logins stop working after a long break. Accounts and saves are kept.

The same file also supports a Firebase project instead (`apiKey` and `projectId` in
`CLOUD_CONFIG`; Authentication with email/password plus a Firestore `saves/{uid}` document that
only its owner may read and write), and when the page is published as a Claude artifact the IDs
are kept in the artifact's own database.

## Development

The source lives in `src/` and is bundled into the single-file `index.html`:

```bash
node blast-squad/build.mjs   # bundle src/ -> index.html and stamp sw.js
```

- `src/DESIGN.md`: the contracts between modules (sim, modes, input word, percepts, view, net)
- `src/js/*.js`: game modules, concatenated in file-name order:
  - `06-sim.js` and `07-modes.js`: the deterministic 30 Hz simulation and the five modes
  - `08-perceive.js`, `09-mind.js` and `10-motor.js`: the AI players
  - `12-net.js` and `13-sync.js`: friendly battles
  - `18-save.js` and `18-savecloud.js`: the save, and accounts with cloud save
  - `17-view.js`: the renderer
- `src/index.template.html`, `src/sw.template.js`: page shell, CSS and offline service worker

Tests and tools (Node 22; the browser tests use Playwright with Chromium, and the online test
also needs the `peer` package):

```bash
node blast-squad/tools/sim-test.cjs                 # rules, every mode and map, every brawler's kit, determinism
node blast-squad/tools/ai-test.cjs                  # AI human-likeness per skill tier, anti-cheat, every mode
node blast-squad/tools/balance-test.cjs [N]         # N bot matches: brawler and side win rates
node blast-squad/tools/progress-sim.cjs --assert    # matches needed to reach 1,000 trophies
NODE_PATH=$(npm root -g) node blast-squad/tools/smoke-test.cjs [shots-dir]   # menus, rewards and a match in every mode
NODE_PATH=$(npm root -g) node blast-squad/tools/render-test.cjs [shots-dir]  # renderer, every HUD, frame time
NODE_PATH=$(npm root -g) node blast-squad/tools/input-test.cjs               # touch, keyboard and gamepad controls
NODE_PATH=$(npm root -g) node blast-squad/tools/perf-test.cjs                # 3v3 trophies by performance, star player count
NODE_PATH=$(npm root -g) node blast-squad/tools/cloud-test.cjs               # accounts: two devices, conflicts, offline (fake backend)
npm install --prefix /tmp/pgl @electric-sql/pglite
NODE_PATH=$(npm root -g) BS_PGLITE=/tmp/pgl node blast-squad/tools/supabase-test.cjs   # accounts against the real SQL (in-memory Postgres)
npm install --prefix /tmp/peer peer
NODE_PATH=$(npm root -g):/tmp/peer/node_modules node blast-squad/tools/net-test.cjs   # two phones, 150 ms lag and 5% loss
```

The characters, art, names and mode names are original. Only the game mechanics and structure
follow the genre's best-known game.

---

## 한국어 안내

**Blast Squad(블래스트 스쿼드)** 는 휴대폰으로 즐기는 3대3 브롤러 게임입니다. 인기 모바일 브롤러
게임의 조작과 규칙, 성장 구조를 최대한 그대로 따랐습니다. 오프라인에서도 AI 동료와 AI 상대가 사람처럼
움직이고, 조준하고, 실수합니다.

**설치해서 하기 (추천)**

저장소 **Settings → Pages** 에서 이 게임이 있는 브랜치와 `/ (root)` 를 선택해 저장하면
`https://<사용자명>.github.io/<저장소>/blast-squad/` 주소가 생깁니다. 휴대폰으로 열고 안드로이드는
**앱 설치**, 아이폰은 **공유 → 홈 화면에 추가** 를 누르세요. 이후에는 인터넷 없이도 실행됩니다.
휴대폰은 가로로 들고 하세요.

**조작**

- 왼쪽을 끌면 이동합니다. 버튼은 원작 휴대폰 화면처럼 크게 배치했습니다(설정에서 크기 조절).
- 빨간 버튼을 톡 치면 자동 조준 공격, 끌었다 놓으면 조준 공격입니다(가운데로 되돌리면 취소).
- 노란 버튼은 슈퍼, 작은 버튼은 가젯입니다(파워 7부터 한 판에 3번).
- 말풍선 버튼은 빠른 채팅과 이모트입니다.
- 볼 모드에서 공을 들고 있으면 공격 버튼은 **슛**, 슈퍼 버튼은 벽을 넘기는 **패스** 입니다.

**모드 (맵은 모드마다 2개 이상, 모두 11개)**

| 모드 | 설명 |
| --- | --- |
| 젬 러시 (젬 그랩) | 3대3. 젬 10개 이상을 들고 15초 버티면 승리합니다. 바닥에 젬이 15개 깔려 있으면 광산이 멈춥니다. 부활 5초. |
| 쇼다운 | 10명 개인전. 상자를 부숴 파워 큐브(체력 +400, 피해 +10%)를 모으세요. 쓰러진 브롤러는 큐브 1개 + 가진 큐브의 1/3(최대 5개)을 떨어뜨립니다. 독가스는 초당 최대 체력의 20%를 깎고(오래 머물수록 더 아픔) 회복을 절반으로 줄입니다. |
| 블래스트 볼 (브롤 볼) | 3대3. 먼저 2골을 넣으면 승리합니다. 2분 30초가 지나도 동점이면 벽이 사라진 연장전(골든 골)을 합니다. 부활 7초, 자기 팀 골대 안에서. |
| 녹아웃 | 3대3. 부활 없는 3판 2선승제입니다. |
| 바운티 | 3대3. 머리 위의 별(2~7개)을 쓰러뜨려 빼앗습니다. 먼저 20개, 또는 2분 뒤 별이 많은 팀이 이깁니다. 부활 3초. |

**브롤러**

15명이 모두 원작 브롤러 한 명씩을 이름과 외형만 바꿔 그대로 옮겼습니다. 체력, 이동 속도, 피해, 사거리,
재장전, 적중당 슈퍼 충전, 가젯(쿨타임 포함)과 스타 파워 수치는 원작의 2026년 9월 밸런스 기준
파워 1 값입니다(모든 브롤러가 빨라진 업데이트: 보통 750, 빠름 800, 매우 빠름 855). 파워 레벨마다 체력과
피해가 10%씩 오르는 것도 원작과 같습니다.

| 브롤러 | 원작 | 희귀도 |
| --- | --- | --- |
| Nova | 쉘리 | 기본 |
| Dax | 콜트 | 희귀 |
| Brick | 엘 프리모 | 희귀 |
| Bramble | 니타 | 희귀 |
| Melody | 포코 | 희귀 |
| Sizzle | 발리 | 희귀 |
| Pip | 다이너마이크 | 초희귀 |
| Gizmo | 제시 | 초희귀 |
| Volt | 리코 | 초희귀 |
| Hawk | 파이퍼 | 영웅 |
| Frost | 게일 | 영웅 |
| Shade | 모티스 | 신화 |
| Zip | 맥스 | 신화 |
| Specter | 레온 | 전설 |
| Thorn | 스파이크 | 전설 |

가젯과 스타 파워는 대부분 원작처럼 2개씩 중에서 골라 장착합니다. 이 게임에 없는 시스템이 필요한 몇 개
(스프링 이젝터, 스니키 스니커즈, 롤리팝 드롭, 커브볼)와 하이퍼차지는 빠져 있습니다.

**사람 같은 AI**

- 자기 휴대폰 화면에 보이는 것만 압니다. 부쉬 속이나 화면 밖은 모릅니다.
- 반응 시간이 사람과 비슷합니다. 초보는 약 0.37초, 고수는 약 0.23초이고, 0.13초보다 빠른 반응은
  없습니다.
- 엄지로 하듯 조준이 살짝 지나쳤다가 바로잡히고, 멀거나 위급할 때 더 빗나갑니다.
- 발밑에 떨어진 장판도 반응 시간이 지나야 알아채고 빠져나갑니다. 쫓아오는 곰이나 사거리 안의 포탑은
  뒤에 있는 브롤러보다 먼저 부숩니다.
- 각자 공격성, 인내심, 욕심, 팀워크, 멘탈(틸트) 성향이 있고 가끔 사람 같은 실수를 합니다.
- 팀원끼리 퀵 채팅 핀으로 소통합니다. 핀은 조금 늦게 도착합니다.
- 트로피가 높을수록 더 잘하는 상대를 만납니다.

**성장**

- 이벤트는 모드마다 한 칸씩 5칸이라 다섯 모드를 언제든 고를 수 있습니다. 맵은 칸마다 4시간마다 바뀝니다.
- 트로피 로드는 총 30,000 트로피까지, 무료 패스는 100티어까지 있습니다. 패스 51~100티어는 보상이
  약 2배이고, 100티어 이후에는 1,000 XP마다 보너스 드롭이 나옵니다.
- 브롤러별 트로피, 트로피 로드, 파워 레벨 1~11, 무료 패스, 스타 드롭 방식의 보상, 일일 퀘스트와
  상점이 있습니다.
- 원작에서 오래 걸리는 **1,000 트로피까지만 빠르게** 했습니다. 총 트로피 1,000 미만에서는 승리
  트로피가 3배이고, 100 트로피 미만인 브롤러는 트로피를 잃지 않습니다. 평균 60~80판이면 1,000에
  도달합니다.
- 1,000 트로피부터는 3배 보너스가 없어집니다.
- 팀 게임은 **개인 성적에 따라 트로피가 달라집니다**. 처치, 피해, 회복, 젬, 골, 바운티 별에서 데스를
  뺀 점수(스타 플레이어를 뽑는 점수)를 팀원과 비교합니다. 녹아웃은 처치 +8·데스 −3, 바운티는 처치
  +5·데스 −2로 킬과 데스 비중이 큽니다. 브롤러마다 평소 점수가 달라서(탱커는 피해량이 적게 나옴) 그
  차이의 절반 정도를 보정합니다. 결과 화면에 "Your play: 1.3× team avg"처럼 내 점수가 표시됩니다.
  팀 평균보다 훨씬 잘하면 이긴 판은 더 받고(1.4배 이상: 4분의 1 더, 1.8배 이상: 절반 더) 진 판은
  덜 깎입니다(1.4배 이상: 절반, 1.1배 이상: 4분의 1 덜). 훨씬 못하면 이겨도 덜 받습니다(0.5배 미만:
  절반, 0.8배 미만: 4분의 1 덜). 진 판에서 원래보다 더 깎이는 일은 없고, 매치 중에 나가면 적용되지
  않습니다. 적용되면 결과 화면에 "Great game: -2 instead of -5"처럼 표시됩니다.
- 로비 프로필과 각 브롤러 화면에 **스타 플레이어 횟수**가 표시됩니다.
- 지면 깎이는 트로피는 원작보다 적습니다. 원작은 높은 구간에서 한 번 지면 여러 판 이긴 만큼
  깎여서, 보통 실력이면 브롤러가 750 트로피 근처에서 멈췄습니다.
  - 팀 게임: 트로피를 유지하는 데 필요한 승률이 400 트로피에서 33%, 1,000에서 50%, 1,200
    이상에서 57%입니다. 예를 들어 1,200 이상이면 승리 +6, 패배 −8입니다(원작 +3, −12).
  - Showdown: 낮은 등수에서 덜 깎이고 높은 구간의 상위 등수 보상이 조금 늘었습니다. 1,200
    이상에서 1등 +8, 10등 −7입니다(원작 +5, −13).

**친구 대전 (온라인)**

- **Friends** 에서 한 사람이 **Create room** 을 누르면 방 코드가 나옵니다. 친구가 그 코드를 입력하고
  **Join** 을 누르면 됩니다.
- 같은 팀 또는 상대 팀을 고를 수 있고, 남는 자리는 AI가 채웁니다. 친선전이라 트로피는 변하지
  않습니다.
- 두 휴대폰이 직접 연결됩니다. 친구의 연결이 잠깐 끊기면 그동안 AI가 대신 조종합니다.
- 연결이 안 되면 한쪽 또는 양쪽 휴대폰을 와이파이에 연결해 보세요.

**계정과 클라우드 저장**

**Settings → Account** 에서 아이디(영문/숫자 3~20자)와 비밀번호(6자 이상)로 계정을 만들면 진행
기록이 온라인에도 저장됩니다. 다른 기기에서 같은 아이디로 로그인하면 트로피, 브롤러, 코인이 그대로
이어집니다. 계정을 만들 때 그 기기에 있던 기록은 그대로 계정에 올라갑니다. 두 기기의 기록이 서로
다르면(한쪽이 오프라인에서 플레이한 경우) 어느 쪽을 남길지 물어봅니다. 소리·그래픽·버튼 크기 설정은
기기마다 따로 유지됩니다. 잊어버린 비밀번호는 재설정할 수 없습니다.

사이트 주인은 처음 한 번 무료 Supabase 프로젝트를 연결해야 합니다(위 "One-time setup" 참고):
supabase.com 에서 프로젝트를 만들고, SQL Editor 에 `tools/supabase-setup.sql` 전체를 붙여 넣어
실행한 뒤, Project URL 과 Publishable key 를 `src/js/18-savecloud.js` 의 `CLOUD_CONFIG` 에 넣고
`node blast-squad/build.mjs` 로 다시 빌드해 커밋하면 됩니다.
