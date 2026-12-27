// How the balancing equations lesson looks.
// Kept inside the lesson's own root, so nothing here touches the rest of the site. Colors come from the site.
export const css = `
:host {
  color-scheme: light;
  --navy: var(--color-brand-600);
  --green: var(--color-accent-600);
  --gd: var(--color-accent-700);
  --gi: #00572a;
  --gb: #e0f4e7;
  --nb: #e3edf7;
  --ink: #1a1f26;
  --muted: #3a424c;
  --line: #c9cfd6;
  --box: #7c8794;
  --gray: #eef0f2;
  --pale: #f6f7f8;
  --gold: #ffd25e;
  --goldb: #fff0c2;
  --red: #b42318;
  --redb: #fde7e4;
}
* {
  box-sizing: border-box;
  min-width: 0;
}
:host {
  color: var(--ink);
  font: 16px/1.55 var(--font-geist-sans), system-ui, sans-serif;
  text-align: left;
}
h1,
h2,
h3 {
  line-height: 1.15;
  margin: 0;
  text-wrap: balance;
  letter-spacing: -0.015em;
}
h2 {
  font-size: clamp(24px, 2.8vw, 34px);
  font-weight: 700;
  color: var(--navy);
}
h3 {
  font-size: 19px;
  font-weight: 650;
  line-height: 1.25;
}
p {
  margin: 0;
  max-width: 66ch;
  text-wrap: pretty;
}
button,
input,
textarea {
  font: inherit;
  color: inherit;
}
button {
  cursor: pointer;
}
button:disabled {
  cursor: default;
}
:focus-visible {
  outline: 3px solid #f2a100;
  outline-offset: 2px;
}
[hidden] {
  display: none !important;
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.small {
  font-size: 14px;
  color: var(--muted);
}
.ctr {
  text-align: center;
  margin-inline: auto;
}
.b {
  min-height: 44px;
  padding: 9px 18px;
  border-radius: 8px;
  border: 1.5px solid var(--box);
  background: #fff;
  font-weight: 600;
}
.b:hover:not(:disabled, .main) {
  border-color: var(--navy);
  background: var(--pale);
}
.b.main {
  background: var(--gd);
  border-color: var(--gd);
  color: #fff;
}
.b.main:hover {
  background: var(--color-accent-800);
}
.b.ok {
  background: var(--gb);
  border-color: var(--green);
  color: var(--gi);
}
.b.no {
  background: var(--redb);
  border-color: var(--red);
  color: #9b1c10;
}
.b[aria-pressed="true"] {
  background: var(--navy);
  border-color: var(--navy);
  color: #fff;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
/* player */
#player {
  position: fixed;
  /* Above the bar at the bottom of student view, when there is one. */
  inset: 0 0 var(--student-bar, 0px);
  z-index: 60;
  background: #fff;
  display: grid;
  grid-template-rows: auto auto 1fr auto;
}
.bar {
  background: var(--navy);
  color: #fff;
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 6px 20px;
}
.bar b {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ic {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  border: 1px solid #ffffff80;
  background: none;
  color: #fff;
  flex: none;
  display: grid;
  place-items: center;
}
.ic:hover,
.wb:hover {
  background: #ffffff22;
}
.ic svg {
  width: 22px;
}
.wb {
  min-height: 44px;
  padding: 6px 16px;
  border: 1px solid #ffffff80;
  border-radius: 8px;
  background: none;
  color: #fff;
  font-weight: 600;
}
.wb[aria-pressed="true"] {
  background: #fff;
  color: var(--navy);
}
.steps {
  display: grid;
  grid-template-columns: repeat(var(--n), 1fr);
  gap: 6px;
  padding: 8px 20px 0;
  max-width: 1140px;
  width: 100%;
  margin: auto;
}
.steps button {
  border: 0;
  background: none;
  padding: 3px 0 2px;
  text-align: left;
  font-size: 14px;
  font-weight: 600;
  color: var(--muted);
  border-top: 5px solid var(--line);
  min-height: 30px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.steps .past {
  border-color: var(--green);
}
.steps [aria-current] {
  border-color: var(--navy);
  color: var(--navy);
}
#stage {
  overflow: auto;
  padding: 14px 20px;
  scroll-padding: 12px;
}
#stage > div {
  max-width: 1100px;
  margin: auto;
  min-height: 100%;
  display: grid;
  align-content: center;
  gap: 16px;
}
#stage h2 {
  font-size: clamp(21px, 2.3vw, 28px);
}
.task {
  display: grid;
  gap: 14px;
}
.next {
  justify-self: end;
}
.foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}
.jump {
  margin-right: auto;
}
.cap {
  font-size: 18px;
}
.cap p + p {
  margin-top: 8px;
}
.tm {
  color: var(--navy);
}
.eqline {
  font-size: 22px;
  font-weight: 650;
  text-align: center;
  margin: auto;
}
.voice {
  display: flex;
  gap: 14px;
  align-items: center;
  background: var(--navy);
  color: #fff;
  padding: 9px 20px;
  min-height: 76px;
}
.voice p {
  flex: 1;
  font-size: 17px;
  line-height: 1.42;
  max-width: none;
}
.av {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  flex: none;
  background: #fff;
  display: grid;
  place-items: center;
}
.bars {
  display: flex;
  gap: 4px;
  align-items: center;
  height: 28px;
}
.bars i {
  width: 5px;
  height: 8px;
  border-radius: 3px;
  background: var(--green);
}
.talk .bars i {
  animation: bar 0.7s ease-in-out infinite alternate;
}
.bars i:nth-child(2) {
  animation-delay: 0.2s !important;
}
.bars i:nth-child(3) {
  animation-delay: 0.35s !important;
}
@keyframes bar {
  to {
    height: 26px;
  }
}
.wb0 {
  justify-items: center;
  text-align: center;
}
.wb0 .row {
  justify-content: center;
}
.over {
  position: absolute;
  top: 56px;
  right: 0;
  bottom: 0;
  width: min(420px, 100%);
  background: #fff;
  z-index: 5;
  border-left: 2px solid var(--navy);
  box-shadow: -8px 0 28px #0002;
  padding: 18px 20px;
  overflow: auto;
}
.over dl {
  margin: 12px 0;
}
.over dl div {
  padding: 10px 0;
  border-top: 1px solid var(--line);
}
.over dt {
  font-weight: 700;
  color: var(--navy);
}
.over dd {
  margin: 0;
}
/* pictures */
.fig {
  display: grid;
  justify-items: center;
  gap: 12px;
  width: 100%;
}
.duo {
  display: grid;
  grid-template-columns: minmax(0, 0.8fr) minmax(0, 1fr);
  gap: 18px 36px;
  align-items: center;
}
.one {
  display: grid;
  gap: 14px;
}
.side {
  display: grid;
  gap: 12px;
  justify-items: center;
  width: 100%;
}
.ch {
  white-space: nowrap;
  letter-spacing: 0.005em;
}
.ch sub,
.ch sup,
.dia sub,
.dia sup {
  font-size: 0.68em;
  line-height: 0;
}
.st {
  font-size: 0.7em;
  font-weight: 550;
  color: var(--muted);
  margin-left: 1px;
}
.arr {
  margin: 0 0.3em;
}
.eqline .ch {
  white-space: normal;
}
.dia {
  position: relative;
  display: grid;
  gap: 42px;
  padding: 6px 4px;
  width: 100%;
  max-width: 860px;
  font-size: 27px;
  font-weight: 650;
}
.dia.sm {
  font-size: 21px;
}
.drow {
  display: grid;
  justify-items: center;
  gap: 2px;
}
.dl0 {
  font-size: 14px;
  font-weight: 600;
  color: var(--muted);
}
.dt {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: baseline;
  gap: 4px 10px;
  line-height: 1.3;
}
.tk {
  position: relative;
  z-index: 1;
  border-radius: 8px;
  padding: 0 5px;
  white-space: nowrap;
}
.tk.cat {
  background: #cfe0f2;
}
.tk.an {
  background: var(--goldb);
  outline: 1.5px solid #dcb95a;
}
.tk.num1 {
  background: var(--gold);
}
.tk.new1 {
  background: #c4ecd2;
}
.tk.j {
  padding: 0;
  margin-inline: -10px 0;
}
.tk.j.num1 {
  padding: 0 3px;
  margin-left: -8px;
}
.wires {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  z-index: 2;
}
.wires path {
  fill: none;
  stroke-width: 3.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.c-navy {
  stroke: var(--navy);
}
.c-gold {
  stroke: #a06a00;
}
.c-green {
  stroke: var(--green);
}
.c-red {
  stroke: var(--red);
}
.new .ln0 {
  stroke-dasharray: 1;
  animation: wire 0.6s var(--d) both;
}
.new .tip {
  animation: tip 0.2s calc(var(--d) + 0.5s) both;
}
@keyframes wire {
  from {
    stroke-dashoffset: 1;
  }
}
@keyframes tip {
  from {
    opacity: 0;
  }
}
.scene {
  width: 100%;
  max-width: 760px;
}
.scene svg {
  width: 100%;
  display: block;
  overflow: visible;
}
.at {
  transition: transform 1.5s cubic-bezier(0.5, 0, 0.3, 1);
}
.drift {
  animation: dr 3.4s calc(var(--k) * -0.6s) ease-in-out infinite alternate;
}
@keyframes dr {
  from {
    transform: translate(-7px, 5px);
  }
  to {
    transform: translate(8px, -6px);
  }
}
[data-s="bright"].done .at:is([data-n="1"], [data-n="3"], [data-n="4"], [data-n="6"]) .drift {
  animation: none;
}
.scq {
  margin-top: 4px;
}
.off {
  opacity: 0.62;
}
.cell {
  width: 46px;
  height: 40px;
  border: 0;
  background: #fff;
  font-weight: 700;
  display: grid;
  place-items: center;
}
button.cell:hover {
  background: var(--nb);
}
span.cell {
  width: 36px;
  height: 28px;
}
/* work */
.num {
  width: 104px;
  height: 46px;
  border: 2px solid var(--box);
  border-radius: 8px;
  text-align: center;
  font-size: 20px;
  font-weight: 650;
  background: #fff;
  padding: 0 4px;
}
.num.good {
  border-color: var(--green);
  background: var(--gb);
}
.num.bad {
  border-color: var(--red);
  background: var(--redb);
}
.num:disabled {
  opacity: 1;
  color: var(--ink);
  -webkit-text-fill-color: var(--ink);
}
.ln {
  border: 2px solid var(--navy);
  border-radius: 12px;
  padding: 10px 14px;
  display: grid;
  gap: 8px;
  background: #fff;
}
.ln.ok {
  border-color: var(--line);
  grid-template-columns: auto 1fr;
  gap: 12px;
  align-items: center;
  padding: 6px 12px;
}
.ln.wait {
  border: 2px dashed var(--line);
  padding: 6px 12px;
}
.ln.wait b {
  color: var(--muted);
  font-weight: 600;
}
.lab b {
  color: var(--navy);
  margin-right: 8px;
}
.lab {
  font-size: 15px;
}
.sol small {
  font-weight: 550;
  font-size: 0.82em;
}
.q {
  white-space: nowrap;
}
.fr {
  display: inline-grid;
  text-align: center;
  vertical-align: middle;
  line-height: 1.35;
  font-size: 0.85em;
}
.fr > span {
  padding: 1px 8px;
  white-space: nowrap;
}
.fr > span:first-child {
  border-bottom: 3px solid var(--ink);
}
.fr > span:last-child {
  border-bottom: 0;
}
.fr s,
.sol s {
  text-decoration-color: var(--red);
  text-decoration-thickness: 2px;
}
.fr.bad {
  background: var(--redb);
  outline: 2px solid var(--red);
  border-radius: 8px;
}
.ctl {
  justify-content: center;
}
.tell:empty {
  display: none;
}
.tell {
  display: grid;
  gap: 8px;
  justify-items: center;
  text-align: center;
  font-size: 17px;
}
.tell > p:not(.yes) {
  background: var(--goldb);
  border-radius: 10px;
  padding: 9px 14px;
}
.yes {
  font-size: 19px;
  text-align: center;
  margin: auto;
  color: var(--gi);
}
.sol {
  border: 2px solid var(--line);
  border-radius: 12px;
  padding: 8px 14px;
  display: grid;
  gap: 6px;
  font-size: 18px;
  width: 100%;
  max-width: 620px;
  margin: auto;
}
.dl {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  align-items: center;
  min-height: 36px;
}
.dl > b:first-child {
  color: var(--navy);
  min-width: 58px;
}
.wrong {
  border-color: var(--red);
}
.wrong .hd b {
  color: #9b1c10;
}
.dl .bad {
  background: var(--redb);
  outline: 2px solid var(--red);
  border-radius: 6px;
  padding: 0 6px;
}
.ba {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  align-items: start;
}
.ba .sol {
  max-width: none;
}
.ask {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: center;
  font-size: 19px;
  font-weight: 600;
}
.ask .b.main {
  font-size: 16px;
}
.br {
  display: grid;
  gap: 4px;
}
.wl {
  display: grid;
  gap: 8px;
  font-size: 18px;
  font-weight: 600;
  max-width: 700px;
  width: 100%;
  margin: auto;
}
.wl textarea {
  width: 100%;
  font-size: 18px;
  font-weight: 400;
  border: 2px solid var(--box);
  border-radius: 10px;
  padding: 12px;
  min-height: 96px;
}
.cmp {
  background: var(--gb);
  border-radius: 10px;
  padding: 12px 16px;
  text-align: left;
  max-width: 700px;
}
.cmp b:first-child {
  display: block;
}
.mine {
  background: var(--pale);
  border-radius: 10px;
  padding: 12px 16px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-width: none;
}
.paper {
  background: #fffdf5;
  border: 1.5px solid var(--box);
  border-radius: 10px;
  padding: 18px 26px;
  display: grid;
  gap: 10px;
  font-size: 18px;
  line-height: 1.75;
  box-shadow: 0 2px 8px #0001;
}
.paper p {
  max-width: none;
}
.paper u {
  display: inline-block;
  min-width: 84px;
  border-bottom: 2px solid var(--ink);
  height: 1.1em;
  text-decoration: none;
}
.paper mark {
  background: var(--gold);
  border-radius: 5px;
  padding: 1px 7px;
  font-weight: 650;
  color: inherit;
}
.paper .rule {
  border-bottom: 2px solid var(--ink);
  height: 1.4em;
}
.paper .map {
  margin: 4px auto;
  background: #fff;
}
/* pictures */
.scale {
  display: grid;
  justify-items: center;
  position: relative;
  width: 220px;
}
.scale .on {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  justify-content: center;
  align-items: end;
  min-height: 84px;
  max-width: 200px;
}
.scale .on svg {
  width: 32px;
  height: 28px;
}
.scale > svg {
  width: 220px;
}
.scale output {
  position: absolute;
  bottom: 0;
  margin-bottom: 17px;
  font-size: 19px;
  font-weight: 700;
  height: 30px;
  display: grid;
  place-items: center;
}
.scale:has(p) output {
  bottom: 28px;
}
.scale p {
  height: 28px;
  font-weight: 600;
  line-height: 28px;
}
.kit {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
  width: 100%;
  max-width: 820px;
}
.panel {
  background: var(--gray);
  border-radius: 12px;
  padding: 12px;
  display: grid;
  gap: 8px;
  align-content: start;
  min-height: 128px;
}
.panel h3 {
  font-size: 16px;
}
.stepper {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: center;
  font-weight: 650;
  font-size: 18px;
}
.stepper button {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  border: 1.5px solid var(--box);
  background: #fff;
  font-size: 22px;
  font-weight: 700;
}
.stepper output {
  min-width: 1.6em;
  text-align: center;
  font-size: 22px;
}
@media (max-width: 860px) {
  .duo,
  .ba {
    grid-template-columns: minmax(0, 1fr);
  }
  .bar {
    padding: 6px 12px;
  }
  .wb {
    padding: 6px 10px;
  }
  .steps {
    padding: 6px 14px 0;
    gap: 4px;
  }
  .steps button:not([aria-current]) {
    color: transparent;
  }
  .steps button {
    overflow: visible;
    font-size: 14px;
    min-height: 26px;
  }
  #stage {
    padding: 0 14px 12px;
    scroll-padding: 90px 0 12px;
  }
  #stage > div {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 12px;
    padding-top: 10px;
  }
  #stage > div > * {
    flex: none;
  }
  #stage h2 {
    position: sticky;
    top: 0;
    z-index: 6;
    background: #fff;
    padding: 8px 0;
    font-size: 19px !important;
    line-height: 1.3;
  }
  #stage h2:has(~ .qline) {
    position: static;
  }
  .task {
    gap: 10px;
  }
  .next {
    align-self: flex-end;
  }
  .cap {
    font-size: 16.5px;
  }
  .duo {
    gap: 12px;
  }
  .map thead td,
  .map tbody th {
    width: 38px;
  }
  .map tbody th small {
    display: none;
  }
  .map th,
  .map td {
    font-size: 17px;
    height: 31px;
    padding: 1px;
  }
  .map thead th {
    font-size: 18px;
  }
  .map thead small {
    font-size: 12px;
  }
  .map tbody th {
    padding-left: 10px;
  }
  .map .num.c {
    width: 62px;
    height: 36px;
    font-size: 16px;
  }
  .four th,
  .four td {
    font-size: 15px !important;
  }
  .four thead th {
    font-size: 15.5px !important;
  }
  .four .num.c {
    width: 52px !important;
    font-size: 15px !important;
  }
  .four thead small {
    font-size: 11px;
  }
  .voice {
    padding: 8px 12px;
    gap: 8px;
    min-height: 64px;
  }
  .voice .av {
    display: none;
  }
  .voice p {
    font-size: 15px;
    max-height: 5.8em;
    overflow: auto;
  }
  .num {
    width: 84px;
    height: 44px;
    font-size: 18px;
  }
  .fr {
    font-size: 0.82em;
  }
  .fr > span {
    padding: 1px 4px;
  }
  .sol {
    font-size: 15px;
  }
  .paper {
    padding: 14px;
    font-size: 16px;
  }
  .eqline {
    font-size: 19px;
  }
  .kit {
    grid-template-columns: 1fr;
    gap: 10px;
  }
  .panel {
    min-height: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  * {
    animation: none !important;
    transition: none !important;
  }
}

@media (max-width: 860px) {
  .duo .side .ln {
    padding: 8px 10px;
    gap: 6px;
  }
  .duo .side .lab {
    font-size: 14px;
  }
}
@media (max-width: 860px) {
  .bar b {
    font-size: 14px;
  }
  .kit[data-sim] {
    grid-template-columns: 1fr 1fr;
  }
  .kit[data-sim] .panel {
    padding: 8px;
    gap: 4px;
    min-width: 0;
  }
  .kit[data-sim] .stepper {
    flex-wrap: nowrap;
    gap: 4px;
  }
}
#stage .ba {
  gap: 14px;
}
@media (min-width: 861px) {
  #stage .task > form > .ask {
    margin: 0;
  }
  #stage .wrong {
    padding-block: 10px;
  }
  #stage .wrong .dl {
    padding-block: 3px;
  }
}

/* Unit 6 answers */
.over {
  width: min(480px, 100%);
}
.over .in {
  display: grid;
  gap: 12px;
}
.over .cls {
  position: sticky;
  top: 0;
  float: right;
  z-index: 3;
}
.now {
  display: grid;
  gap: 12px;
  justify-items: center;
  width: 100%;
}
.now h3 {
  text-align: center;
  font-weight: 600;
}
.now:empty,
.sum:empty {
  display: none;
}
.lb {
  color: var(--navy);
  margin-right: 8px;
  font-weight: 700;
}
.wd {
  display: grid;
  gap: 12px;
  justify-items: center;
  width: 100%;
}
.w-pick {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}
.opt {
  font-size: 18px;
  min-height: 50px;
  border-width: 2px;
}
.sum {
  display: grid;
  gap: 2px;
  font-size: 19px;
  font-weight: 600;
  justify-items: center;
}
.sum .dl {
  justify-content: center;
  min-height: 32px;
  text-align: center;
}
.sum .dl > b:first-child {
  min-width: 0;
  font-size: 15px;
}
.sum .dl > span::before {
  content: "✓";
  color: var(--green);
  margin-right: 7px;
  font-weight: 700;
}
.sum .fixd > span::before {
  content: "→";
  color: #8a5b00;
}
.w-tap {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 8px;
  justify-content: center;
  align-items: center;
  font-size: 23px;
  font-weight: 650;
}
.tok {
  min-height: 46px;
  padding: 4px 12px;
  border: 2px solid var(--box);
  border-radius: 10px;
  background: #fff;
  font-weight: 650;
}
.tok:hover {
  border-color: var(--navy);
}
.tok[aria-pressed="true"] {
  background: var(--gold);
  border-color: #8a5b00;
}
.cross .tok[aria-pressed="true"] {
  background: #eef0f2;
  text-decoration: line-through;
  text-decoration-color: var(--red);
  text-decoration-thickness: 3px;
}
.tok.bad {
  border-color: var(--red);
  background: var(--redb);
}
.ions {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  justify-content: center;
  align-items: stretch;
}
.made {
  border-radius: 12px;
  padding: 10px 16px;
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 6px;
  font-size: 24px;
  min-width: 150px;
}
.made {
  border: 2px solid var(--navy);
  min-width: 220px;
  gap: 0;
}
.off.off {
  opacity: 1;
}
.made .small {
  font-weight: 600;
}
.balq,
.filq {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 10px;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  font-weight: 650;
}
.cof {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  white-space: nowrap;
}
.balq .num,
.filq .num {
  width: 54px;
  height: 46px;
}
.filq .num.w {
  width: 90px;
}
.tally {
  border-collapse: collapse;
  font-size: 17px;
}
.tally th {
  text-align: right;
  padding: 3px 12px 3px 0;
  font-weight: 600;
}
.tally td {
  padding: 3px 14px;
  border: 1px solid var(--line);
  white-space: nowrap;
}
.tally .eqy {
  background: var(--gb);
}
.tally .eqn0 {
  background: var(--redb);
}
.paper .dia {
  margin: auto;
  font-size: 21px;
}
.paper .ch {
  font-weight: 600;
}
.tell .ch {
  font-weight: 600;
}
@media (max-width: 860px) {
  .dia {
    font-size: 19px;
    gap: 36px;
  }
  .dia.sm,
  .paper .dia {
    font-size: 16px;
  }
  .dt {
    gap: 4px 6px;
  }
  .tk.j {
    margin-inline: -6px 0;
  }
  .cell {
    width: 42px;
    height: 38px;
  }
  .w-tap {
    font-size: 19px;
    gap: 6px;
  }
  .tok {
    padding: 4px 9px;
  }
  .balq,
  .filq {
    font-size: 19px;
    gap: 7px 6px;
  }
  .balq .num,
  .filq .num {
    width: 44px;
    height: 42px;
  }
  .ions {
    gap: 8px;
  }
  .made {
    min-width: 0;
    width: 100%;
  }
  .sum {
    font-size: 16.5px;
  }
  .opt {
    font-size: 16px;
  }
  .now h3 {
    font-size: 17px;
  }
  .bar {
    gap: 6px;
  }
  .tally td {
    padding: 3px 8px;
  }
  .tally {
    font-size: 15px;
  }
  .st {
    margin-left: 0;
  }
}
.four4 {
  list-style: none;
  counter-reset: n;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}
.four4 li {
  counter-increment: n;
  border: 2px solid var(--line);
  border-radius: 10px;
  padding: 5px 14px;
  font-weight: 600;
  color: var(--muted);
}
.four4 li::before {
  content: counter(n) ". ";
}
.four4 .on {
  border-color: var(--navy);
  background: var(--navy);
  color: #fff;
}
.four4 .ok {
  border-color: var(--green);
  background: var(--gb);
  color: var(--gi);
}
@media (max-width: 860px) {
  .four4 li {
    padding: 3px 9px;
    font-size: 14px;
  }
}
.sum .ch {
  white-space: normal;
}
.drow.below .dl0 {
  order: 2;
}
h2 .ch {
  white-space: normal;
}
.halves {
  display: grid;
  grid-template-columns: auto auto auto;
  align-items: center;
  justify-content: center;
  gap: 14px;
  font-size: 21px;
  font-weight: 650;
  width: 100%;
}
.halves .dia {
  width: auto;
}
@media (max-width: 860px) {
  .halves {
    grid-template-columns: 1fr;
    gap: 4px;
    justify-items: center;
  }
  .halves > .arr {
    transform: rotate(90deg);
  }
  .halves .dia {
    gap: 30px;
  }
}
.side .sum {
  order: 0;
}
.side .tell.up {
  order: 1;
}
.side .now {
  order: 2;
}
.side .tell {
  order: 3;
}
.side .ctl {
  order: 4;
}
.side .tell.up {
  order: 1;
}
@media (max-width: 860px) {
  .steps button:last-child {
    text-align: right;
    direction: rtl;
  }
}

/* Balancing */
.ct {
  border-collapse: collapse;
  font-size: 18px;
  margin: auto;
}
.ct th,
.ct td {
  padding: 5px 14px;
  border: 1px solid var(--line);
  text-align: center;
}
.ct tr:first-child th {
  font-size: 15px;
  font-weight: 600;
  color: var(--muted);
  background: var(--pale);
}
.ct th[scope="row"] {
  font-weight: 700;
}
.ct .eqy td {
  background: var(--gb);
}
.ct .eqn0 td {
  background: var(--redb);
}
.ct .mk {
  font-weight: 700;
  color: var(--gi);
}
.ct .eqn0 .mk {
  color: #9b1c10;
}
.ct .hi th {
  background: var(--gold);
}
.ct .num {
  width: 70px;
}
.pbox {
  display: grid;
  justify-items: center;
  align-content: start;
  gap: 8px;
}
.pf {
  font-size: 22px;
}
.pics {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  justify-content: center;
  align-items: start;
}
.pics > .arr,
.pics > .pl0 {
  font-size: 24px;
  font-weight: 650;
  margin-top: 2px;
}
.ms {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: center;
  align-content: start;
  min-height: 112px;
  width: 190px;
}
.mol {
  width: calc(var(--w) * var(--ms, 0.62) * 1px);
  height: auto;
}
.mrow {
  --ms: 0.8;
  display: flex;
  flex-wrap: wrap;
  gap: 12px 16px;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  font-weight: 650;
}
.mg {
  display: grid;
  justify-items: center;
  gap: 6px;
}
.mg > div {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
  align-items: center;
}
.rd {
  color: #9b1c10;
}
.gd {
  color: var(--gi);
}
.two2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 28px;
  width: 100%;
  max-width: 820px;
}
.two2 > div {
  display: grid;
  justify-items: center;
  gap: 12px;
  text-align: center;
  border-top: 4px solid var(--green);
  padding-top: 12px;
  align-content: start;
}
.two2 > div + div {
  border-color: var(--red);
}
.two2 b {
  font-size: 19px;
}
.fs {
  margin: 0;
  padding: 0;
  list-style: none;
  counter-reset: n;
  display: grid;
  gap: 10px;
  max-width: 760px;
  width: 100%;
  font-size: 19px;
}
.fs li {
  counter-increment: n;
  display: block;
  position: relative;
  padding: 8px 0 8px 58px;
  border-bottom: 1px solid var(--line);
}
.fs li::before {
  content: counter(n);
  position: absolute;
  left: 0;
  top: 4px;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--navy);
  color: #fff;
  display: grid;
  place-items: center;
  font-weight: 700;
}
.beq {
  font-size: 28px;
}
.cnew {
  background: var(--gold);
  border-radius: 7px;
  padding: 0 6px;
  margin-right: 2px;
}
.beq .fr,
.wn .fr,
.filq .fr {
  font-size: 0.72em;
  vertical-align: middle;
  margin-right: 4px;
}
.wk {
  display: grid;
  grid-template-columns: auto minmax(0, 440px);
  gap: 16px 40px;
  align-items: center;
  justify-content: center;
  width: 100%;
}
.wn {
  display: grid;
  gap: 14px;
  font-size: 19px;
  min-height: 150px;
  align-content: center;
}
.wn .dia {
  gap: 32px;
}
.foot .bk {
  margin-right: auto;
}
.filq .fr .num {
  height: 40px;
  margin: 3px 0;
}
.sum .fr {
  font-size: 0.66em;
  margin-right: 3px;
}
.sum .fr > span:first-child {
  border-bottom-width: 2px;
}
.wrong + * {
  margin-top: 0;
}
@media (max-width: 860px) {
  .ct {
    font-size: 15.5px;
  }
  .ct th,
  .ct td {
    padding: 3px 9px;
  }
  .ct tr:first-child th {
    font-size: 13.5px;
  }
  .beq {
    font-size: 20px;
  }
  .wk {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    justify-items: center;
  }
  .wn {
    font-size: 16.5px;
    min-height: 0;
    text-align: center;
  }
  .mrow {
    --ms: 0.56;
    gap: 8px;
    font-size: 18px;
  }
  .pics {
    gap: 8px 6px;
  }
  .pics .stepper {
    gap: 4px;
    font-size: 16px;
  }
  .pics .stepper output {
    min-width: 1em;
  }
  .ms {
    width: 118px;
    min-height: 84px;
    --ms: 0.44;
    gap: 4px;
  }
  .pf {
    font-size: 18px;
  }
  .pics > .arr {
    width: 100%;
    text-align: center;
    margin: 0;
    transform: rotate(90deg);
  }
  .two2 {
    gap: 12px;
  }
  .two2 b {
    font-size: 16px;
  }
  .fs {
    font-size: 16.5px;
    gap: 4px;
  }
  .fs li {
    padding: 5px 0 7px 46px;
  }
  .fs li::before {
    width: 34px;
    height: 34px;
  }
  .duo .fig .ct {
    font-size: 14.5px;
  }
}
@media (max-width: 860px) {
  .four4 {
    gap: 4px;
    flex-wrap: nowrap;
  }
  .four4 li {
    padding: 3px 6px;
    font-size: 13px;
    white-space: nowrap;
  }
  .teach .foot {
    position: sticky;
    bottom: -12px;
    background: #fff;
    padding: 8px 0;
    z-index: 5;
    align-self: stretch;
  }
  .pics {
    display: grid;
    gap: 4px;
    width: 100%;
    justify-content: stretch;
  }
  .pics .pbox {
    grid-template-columns: 62px 1fr auto;
    align-items: center;
    justify-items: start;
  }
  .pics .ms {
    width: auto;
    min-height: 0;
    --ms: 0.34;
    justify-content: start;
  }
  .pics > .pl0 {
    display: none;
  }
  .pics > .arr {
    transform: rotate(90deg);
    line-height: 1;
  }
}
@media (max-width: 860px) {
  .wn > p {
    order: -1;
  }
  .foot .jump {
    padding: 9px 12px;
    font-size: 15px;
  }
}

/* in the site */
#saved {
  font-size: 14px;
  color: #ffffffd9;
  white-space: nowrap;
}
.steps {
  grid-template-columns: repeat(var(--n), 1fr);
}
.steps button:disabled {
  cursor: default;
}
#gloss .row {
  justify-content: space-between;
}
.wl textarea:disabled {
  color: var(--ink);
  opacity: 1;
}
.fx .b.main,
.rq .b.main {
  font-size: 16px;
}
`;
