// How the mole ratios lesson looks.
// Kept inside the lesson's own root, so nothing here touches the rest of the site. Colors come from the site.
export const css = `
:host {
  color-scheme: light;
  --navy: var(--color-brand-600);
  --green: var(--color-accent-600);
  --greenink: #00572a;
  --greenbg: #e0f4e7;
  --ink: #1a1f26;
  --muted: #3a424c;
  --line: #c9cfd6;
  --box: #7c8794;
  --gray: #eef0f2;
  --pale: #f6f7f8;
  --gold: #ffd25e;
  --goldbg: #fff0c2;
  --red: #b42318;
  --redbg: #fde7e4;
  --h: #ffffff;
  --o: #d8372a;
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
  line-height: 1.12;
  margin: 0;
  text-wrap: balance;
  letter-spacing: -0.015em;
}
h2 {
  font-size: clamp(26px, 3vw, 36px);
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
select,
textarea {
  font: inherit;
  color: inherit;
}
button {
  cursor: pointer;
}
button:disabled {
  cursor: not-allowed;
}
:focus-visible {
  outline: 3px solid #f2a100;
  outline-offset: 2px;
}
.b {
  min-height: 44px;
  padding: 9px 18px;
  border-radius: 8px;
  border: 1.5px solid var(--box);
  background: #fff;
  font-weight: 600;
  text-align: center;
}
.b:hover:not(:disabled, .on, .ok, .no, .main) {
  border-color: var(--navy);
  background: var(--pale);
}
.b.main {
  background: var(--green);
  border-color: var(--green);
  background: var(--color-accent-700);
  color: #fff;
}
.b.main:hover:not(:disabled) {
  background: var(--color-accent-800);
}
.b:disabled {
  opacity: 0.5;
}
.b.ok {
  background: var(--greenbg);
  border-color: var(--green);
  color: var(--greenink);
  opacity: 1;
}
.b.no {
  background: var(--redbg);
  border-color: var(--red);
  color: #9b1c10;
  opacity: 1;
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.small {
  font-size: 14px;
  color: var(--muted);
}

.ctl {
  display: grid;
  gap: 16px;
  align-content: center;
}
.voice {
  display: flex;
  gap: 14px;
  align-items: center;
  background: var(--navy);
  color: #fff;
  padding: 12px 20px;
  min-height: 84px;
}
.voice p {
  flex: 1;
  font-size: 17px;
  line-height: 1.45;
  max-width: none;
}
.av {
  width: 58px;
  height: 58px;
  border-radius: 14px;
  flex: none;
  position: relative;
  overflow: hidden;
  background: #fff;
  display: grid;
  place-items: center;
}
.bars {
  display: flex;
  gap: 4px;
  align-items: center;
  height: 30px;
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
.bars i:nth-child(4) {
  animation-delay: 0.1s !important;
}
@keyframes talk {
  50% {
    background-position: 100% 0;
  }
}
@keyframes bar {
  to {
    height: 28px;
  }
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
.ic:hover {
  background: #ffffff22;
}
.ic svg {
  width: 22px;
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
  gap: 14px;
  align-items: center;
  padding: 6px 20px;
}
.bar b {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.steps {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 6px;
  padding: 10px 20px 0;
  max-width: 1100px;
  width: 100%;
  margin: auto;
}
.steps button {
  border: 0;
  background: none;
  padding: 4px 0 6px;
  text-align: left;
  font-size: 14px;
  font-weight: 600;
  color: var(--muted);
  border-top: 5px solid var(--line);
  min-height: 36px;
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
  padding: 20px;
}
#stage > div {
  max-width: 1000px;
  margin: auto;
  min-height: 100%;
  display: grid;
  align-content: center;
  gap: 22px;
}
#stage h2 {
  font-size: clamp(22px, 2.6vw, 30px);
}
.next {
  margin-left: auto;
}
@keyframes pop {
  0% {
    transform: scale(0.2);
  }
  60% {
    transform: scale(1.15);
  }
}
table {
  border-collapse: collapse;
  width: 100%;
  font-size: 15px;
}
th,
td {
  padding: 7px 12px;
  text-align: left;
  border-bottom: 1px solid var(--line);
}
th {
  font-weight: 600;
  color: var(--muted);
  font-size: 14px;
}
tbody tr:nth-child(even) {
  background: var(--pale);
}
td {
  font-variant-numeric: tabular-nums;
}
input[type="range"] {
  width: 100%;
  height: 44px;
  accent-color: var(--navy);
  margin: 0;
}
.calc {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  align-items: center;
  justify-content: center;
  font-size: clamp(20px, 3vw, 30px);
  font-weight: 650;
}
.num {
  width: 130px;
  height: 52px;
  border: 2px solid var(--box);
  border-radius: 8px;
  text-align: center;
  font-size: 22px;
  font-weight: 650;
}
.lit {
  border-radius: 4px;
  padding: 2px 4px;
}

label {
  display: grid;
  gap: 4px;
  font-size: 14px;
  font-weight: 600;
}
label input,
label textarea,
label select {
  font-weight: 400;
  font-size: 16px;
  border: 1.5px solid var(--box);
  border-radius: 8px;
  padding: 9px 11px;
  width: 100%;
  background: #fff;
}
ul {
  margin: 0;
  padding-left: 20px;
  display: grid;
  gap: 8px;
}
.new {
  border: 2px solid var(--green);
}
ol {
  margin: 0;
  padding-left: 24px;
  display: grid;
  gap: 12px;
}
ol li::marker {
  font-weight: 700;
  color: var(--navy);
}
svg text {
  font-family: inherit;
}
@media (max-width: 860px) {
  .voice {
    padding: 8px 12px;
    display: grid;
    grid-template-columns: 46px 1fr 44px;
    gap: 4px 12px;
  }
  .voice .av,
  .voice p {
    grid-row: 1/3;
  }
  .voice .again {
    grid-area: 1/3;
  }
  .voice .mute {
    grid-area: 2/3;
  }
  .voice p {
    font-size: 15px;
  }
  .av {
    width: 46px;
    height: 46px;
  }
  #stage {
    padding: 16px 14px;
  }
  .steps {
    padding: 8px 14px 0;
  }
  .steps button {
    font-size: 13px;
    line-height: 1.2;
  }
  .bar {
    padding: 6px 12px;
  }
  #stage > div {
    align-content: start;
  }
}
@media (prefers-reduced-motion: reduce) {
  * {
    animation: none !important;
    transition: none !important;
  }
}
.steps {
  grid-template-columns: repeat(6, 1fr);
}
.ask {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  font-weight: 600;
}
.fr {
  display: inline-grid;
  text-align: center;
  vertical-align: middle;
  line-height: 1.3;
}
.fr span:first-child {
  border-bottom: 4px solid var(--ink);
  padding: 0 10px 4px;
}
.fr span:last-child {
  padding-top: 4px;
}
@media (max-width: 860px) {
  .steps button {
    font-size: 12.5px;
  }
}
/* teach first */
#stage > div {
  gap: 18px;
}
.know {
  color: var(--navy);
}
.want {
  color: #00702f;
}
.rec {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  justify-content: center;
  align-items: center;
}
.ing {
  display: grid;
  justify-items: center;
  padding: 8px 16px;
  border-radius: 12px;
  border: 2px solid var(--line);
  background: #fff;
  min-width: 104px;
}
.ing svg {
  width: 48px;
  height: 40px;
}
.ing strong {
  font-size: 26px;
  line-height: 1.3;
}
.ing i {
  font-style: normal;
}
.ing small {
  font-size: 14px;
  color: var(--muted);
}
.food .ing strong {
  font-size: 18px;
}
.ing.know {
  border-color: var(--navy);
  background: #e3edf7;
}
.ing.want {
  border-color: var(--green);
  background: var(--greenbg);
}
.ing.off {
  opacity: 0.55;
}
.op {
  font-size: 26px;
  font-weight: 700;
}
.map {
  display: grid;
  gap: 14px;
}
.map .rec {
  display: grid;
  grid-template-columns: 1fr 24px 1fr 24px 1fr;
  max-width: 640px;
  width: 100%;
  margin: auto;
  gap: 8px;
}
.map .ing {
  min-width: 0;
  padding: 8px 4px;
  text-align: center;
}
.big1 .ing i {
  background: var(--gold);
  border-radius: 6px;
  padding: 0 7px;
  margin-right: 2px;
}
.small1 .rec:not(.food) .ing i {
  opacity: 0.3;
}
.cap {
  font-size: 18px;
  margin: auto;
}
.map + div .cap {
  text-align: center;
}
.pic3:empty {
  display: none;
}
.loose {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: center;
  background: var(--gray);
  border-radius: 12px;
  padding: 12px;
  min-height: 64px;
  align-items: center;
}
.loose svg,
.g svg {
  width: 36px;
  height: 30px;
}
.gs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}
.g {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 2px solid var(--box);
  border-radius: 12px;
  padding: 8px 10px;
  background: #fff;
  animation: pop 0.35s backwards;
}
.g span {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  max-width: 114px;
}
.g em {
  font-style: normal;
  font-weight: 700;
}
.g .wn {
  color: #00702f;
  font-size: 20px;
  min-width: 24px;
}
.kit {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 20px;
  margin-bottom: 16px;
}
.kit > div {
  display: grid;
  gap: 8px;
  align-content: start;
}
.kit .g {
  padding: 6px 8px;
}
.kit .g svg {
  width: 28px;
  height: 24px;
}
#x {
  display: grid;
  justify-items: center;
}
#x > * {
  width: 100%;
}
#mk {
  width: auto;
}
#x:empty {
  display: none;
}
.work2 {
  display: grid;
  gap: 10px;
  max-width: 760px;
  width: 100%;
  margin: auto;
}
.ln {
  display: grid;
  grid-template-columns: 240px 1fr;
  gap: 6px 16px;
  align-items: center;
  padding: 10px 16px;
  border-radius: 12px;
  border: 2px solid var(--line);
  background: #fff;
  min-height: 72px;
}
.ln.now {
  border-color: var(--navy);
}
.ln.wait {
  opacity: 0.55;
}
.lab {
  font-size: 16px;
}
.eqn {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  font-size: 24px;
}
.eqn > span {
  font-size: 18px;
}
.eqn .num {
  width: 78px;
  height: 48px;
  font-size: 22px;
}
.num.good {
  border-color: var(--green);
  background: var(--greenbg);
}
.num.bad {
  border-color: var(--red);
  background: var(--redbg);
}
.num:disabled {
  opacity: 1;
  color: var(--ink);
}
.tell:empty {
  display: none;
}
.tell {
  display: grid;
  gap: 8px;
  justify-items: center;
  text-align: center;
  font-size: 18px;
}
.tell p:not(.yes) {
  background: var(--goldbg);
  border-radius: 10px;
  padding: 10px 16px;
}
.yes {
  font-size: 20px;
  text-align: center;
  margin: auto;
  color: var(--greenink);
}
.ctl2 {
  justify-content: center;
}
.cnt {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  max-width: 640px;
  width: 100%;
  margin: auto;
}
.cnt > div {
  background: var(--gray);
  border-radius: 12px;
  padding: 16px;
  display: grid;
  text-align: center;
}
.cnt strong {
  font-size: 24px;
  color: var(--navy);
}
.one {
  font-size: clamp(18px, 2.4vw, 26px);
}
@media (max-width: 860px) {
  .ing {
    min-width: 0;
    padding: 6px 10px;
  }
  .ing svg {
    width: 36px;
    height: 30px;
  }
  .ing strong {
    font-size: 20px;
  }
  .food .ing strong {
    font-size: 15px;
  }
  .rec {
    gap: 6px 8px;
  }
  .op {
    font-size: 20px;
  }
  .ln {
    grid-template-columns: 1fr;
    padding: 10px 12px;
  }
  .kit {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .loose svg,
  .g svg {
    width: 28px;
    height: 24px;
  }
  .g {
    padding: 6px;
  }
  .g span {
    max-width: 86px;
  }
  .eqn {
    gap: 8px;
  }
  .eqn .num {
    width: 62px;
  }
  .steps button {
    font-size: 12px;
  }
  #stage > div {
    gap: 14px;
  }
}
@media (max-width: 600px) {
  .g svg {
    width: 23px;
    height: 19px;
  }
  .g {
    gap: 4px;
    padding: 5px;
  }
  .g span {
    max-width: 72px;
  }
  .rec:has(> :nth-child(6)) {
    flex-wrap: nowrap;
    gap: 3px;
  }
  .rec:has(> :nth-child(6)) .ing {
    padding: 5px 4px;
    flex: 1 1 0;
  }
  .rec:has(> :nth-child(6)) strong {
    font-size: 16px;
  }
  .rec:has(> :nth-child(6)) small {
    font-size: 12px;
    line-height: 1.2;
    text-align: center;
  }
  .rec:has(> :nth-child(6)) .op {
    font-size: 16px;
  }
  .kit .g svg {
    width: 23px;
    height: 19px;
  }
}
/* arrows: every number shows where it came from */
.flow {
  position: relative;
  display: grid;
  gap: 58px;
  padding-bottom: 0;
}
.flow:has(.carry) {
  padding-bottom: 44px;
}
.srcs {
  display: flex;
  gap: 22px;
  justify-content: center;
  align-items: stretch;
}
.have {
  display: grid;
  align-content: end;
  justify-items: center;
  border: 2px dashed var(--navy);
  border-radius: 12px;
  padding: 8px 14px;
  background: #fff;
}
.have small {
  font-size: 14px;
  color: var(--muted);
}
.have strong {
  font-size: 22px;
  color: var(--navy);
  line-height: 1.5;
  white-space: nowrap;
}
.have i {
  font-style: normal;
}
.flow .work2 {
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  max-width: none;
}
.flow .ln {
  grid-template-columns: 104px 1fr;
  padding: 14px;
}
.flow .ln:only-child {
  grid-column: 1/3;
  justify-self: center;
  min-width: 470px;
}
.flow .lab {
  font-size: 15px;
  line-height: 1.35;
}
.lab b {
  display: block;
  font-size: 17px;
  color: var(--navy);
}
.flow .eqn {
  flex-wrap: nowrap;
  justify-content: center;
  align-items: start;
  gap: 10px;
}
.eqn em {
  font-style: normal;
  font-weight: 700;
  line-height: 46px;
}
.eqn .cell {
  display: grid;
  justify-items: center;
  font-size: 24px;
}
.cell small {
  font-size: 13px;
  line-height: 1.3;
  color: var(--muted);
  white-space: nowrap;
  height: 18px;
}
.cell .n,
.cell .num {
  height: 46px;
  min-width: 48px;
  display: grid;
  place-items: center;
  padding: 0 6px;
  border-radius: 9px;
  border: 2px solid transparent;
}
.cell .num {
  border-color: var(--box);
  width: 64px;
}
.cell .num.good {
  border-color: var(--green);
}
.cell .num.bad {
  border-color: var(--red);
}
.ing i {
  border-radius: 7px;
  padding: 0 6px;
  margin-right: 2px;
}
.ghost {
  visibility: hidden;
  width: 0;
  display: inline-block;
  padding: 0 !important;
  margin: 0 !important;
}
.ghost.lit {
  visibility: visible;
  width: auto;
  padding: 0 6px !important;
  margin-right: 3px !important;
  border: 2px dashed;
  line-height: 1.05;
}
.lit.c-n {
  background: #d5e4f4;
}
.lit.c-a {
  background: #cfe9ff;
}
.lit.c-k {
  background: var(--gold);
}
.lit.c-b {
  background: #c4ecd2;
}
.lit.c-a {
  outline: 2px solid #1f6fb5;
}
.lit.c-n {
  outline: 2px solid var(--navy);
}
.lit.c-k {
  outline: 2px solid #8a5b00;
}
.lit.c-b {
  outline: 2px solid var(--green);
}
.have .lit {
  border-radius: 7px;
  padding: 0 6px;
}
.num.lit:not(.good, .bad, :focus-visible) {
  background: #fff;
}
.num.lit:focus-visible {
  outline: 3px solid #f2a100;
}
.calc .lit {
  border-radius: 8px;
  padding: 0 8px;
}
.num.good.lit {
  background: var(--greenbg);
}
.num.good.lit.c-k {
  background: var(--gold);
}
.num.good.lit.c-a {
  background: #cfe9ff;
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
  stroke-width: 3.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.w-n {
  stroke: var(--navy);
}
.w-a {
  stroke: #1f6fb5;
}
.w-k {
  stroke: #a06a00;
}
.w-b {
  stroke: var(--green);
}
.new .ln0 {
  stroke-dasharray: 1;
  animation: wire 0.8s var(--d) both;
}
.new .tip {
  animation: tip 0.2s calc(var(--d) + 0.75s) both;
}
@keyframes wire {
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
}
@keyframes tip {
  from {
    opacity: 0;
  }
}
.fly {
  opacity: 0;
}
.fly.go {
  animation: fly 1s both;
}
.fly circle {
  fill: #fff;
  stroke-width: 3;
}
.fly text {
  stroke: none;
  fill: var(--ink);
  font-weight: 700;
  font-size: 17px;
}
@keyframes fly {
  0%,
  80% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
}
.carry {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 4px;
  text-align: center;
  font-size: 15px;
  font-weight: 600;
  color: #6b4600;
  margin: auto;
}
.down {
  display: grid;
  grid-template-columns: 1fr 24px 1fr 24px 1fr;
  max-width: 640px;
  width: 100%;
  margin: auto;
  gap: 8px;
  font-size: 28px;
  font-weight: 700;
  line-height: 1;
  text-align: center;
  color: var(--navy);
}
.down span:nth-child(2) {
  grid-column: 3;
}
.down span:nth-child(3) {
  grid-column: 5;
}
.map {
  gap: 8px;
}
.join {
  display: grid;
  gap: 14px;
}
@media (max-width: 860px) {
  .flow {
    gap: 48px;
  }
  .srcs {
    flex-direction: column-reverse;
    gap: 10px;
    align-items: center;
  }
  .have {
    align-self: flex-start;
    margin-left: 92px;
    display: flex;
    gap: 8px;
    align-items: baseline;
    padding: 3px 10px;
    margin-bottom: -22px;
  }
  .have strong {
    font-size: 18px;
  }
  .flow .work2 {
    grid-template-columns: 1fr;
    gap: 50px;
    padding-right: 24px;
  }
  .flow .ln {
    grid-template-columns: 78px 1fr;
    padding: 10px;
  }
  .flow .ln:only-child {
    grid-column: 1;
    min-width: 0;
    width: 100%;
  }
  .flow .lab {
    font-size: 14px;
  }
  .flow .eqn {
    gap: 6px;
  }
  .cell .n,
  .cell .num {
    min-width: 40px;
  }
  .cell .num {
    width: 52px;
  }
  .flow:has(.carry) {
    padding-bottom: 0;
  }
  .carry {
    display: none;
  }
}
.rt {
  font-size: 34px;
  font-weight: 700;
  text-align: center;
  margin: auto;
}
.rt b {
  border-radius: 9px;
  padding: 2px 14px;
}
.rt small {
  display: block;
  font-size: 17px;
  font-weight: 500;
  margin-top: 8px;
}
.rq .num {
  width: 72px;
}
.paper {
  background: #fffdf5;
  border: 1.5px solid var(--box);
  border-radius: 10px;
  padding: 20px 26px;
  display: grid;
  gap: 12px;
  font-size: 18px;
  line-height: 1.75;
  box-shadow: 0 2px 8px #0001;
}
.paper p {
  max-width: none;
}
.paper u {
  display: inline-block;
  min-width: 76px;
  border-bottom: 2px solid var(--ink);
  height: 1.1em;
  text-decoration: none;
  vertical-align: baseline;
}
.paper p:last-child u {
  min-width: 44px;
}
.paper mark {
  background: var(--gold);
  border-radius: 5px;
  padding: 1px 7px;
  font-weight: 650;
  color: inherit;
}
@media (max-width: 860px) {
  .have {
    display: none;
  }
  .qn {
    background: #d5e4f4;
    outline: 2px solid var(--navy);
    border-radius: 7px;
    padding: 0 6px;
    margin-left: 2px;
  }
  .flow .rec {
    flex-wrap: nowrap;
    gap: 5px;
  }
  .flow .ing {
    padding: 6px 8px;
  }
  .food .ing strong {
    font-size: 14px;
  }
  .paper {
    padding: 14px;
    font-size: 16px;
  }
  .eqn .cell {
    font-size: 21px;
  }
}
.v {
  border-radius: 6px;
  padding: 3px 10px;
  white-space: nowrap;
}
/* notes page */
.steps {
  grid-template-columns: repeat(8, 1fr);
}
.paper {
  gap: 10px;
  line-height: 1.7;
}
.paper .flow {
  gap: 46px;
  margin: 4px 0;
}
.paper .flow .rec {
  gap: 6px;
}
.paper .ing {
  min-width: 0;
  padding: 6px 10px;
}
.paper .srcs {
  gap: 14px;
}
.paper .flow .ln {
  background: #fff;
}
.hole.n {
  border: 2px dashed var(--box) !important;
  background: #fff;
}
.paper .rule {
  border-bottom: 2px solid var(--ink);
  height: 1.4em;
}
.paper i {
  font-style: normal;
}
.paper p i {
  color: var(--muted);
  font-style: italic;
}
@media (max-width: 860px) {
  .steps button:not([aria-current]) {
    color: transparent;
  }
  .steps button {
    white-space: nowrap;
    font-size: 14px;
    min-height: 30px;
  }
  .paper .flow .rec {
    gap: 4px;
  }
}
/* vocabulary */
.tm {
  color: var(--navy);
}
.small1 .sb {
  background: var(--gold);
  border-radius: 5px;
  padding: 0 5px;
  margin-left: 2px;
}
.small1 .rec:not(.food) .ing i {
  opacity: 1;
}
.sides {
  display: grid;
  grid-template-columns: 1fr 24px 1fr 24px 1fr;
  gap: 8px;
  max-width: 640px;
  width: 100%;
  margin: -8px auto 0;
  text-align: center;
}
.sides b {
  border-top: 3px solid var(--navy);
  padding-top: 4px;
  color: var(--navy);
}
.sides b:first-child {
  grid-column: 1/4;
}
.sides b:last-child {
  grid-column: 5;
}
.atoms {
  max-width: 640px;
  margin: auto;
  font-size: 18px;
}
.atoms th {
  font-size: 15px;
}
.np {
  display: grid;
  gap: 10px;
  margin: auto;
}
.np label {
  display: grid;
  grid-template-columns: 190px auto;
  align-items: center;
  font-size: 19px;
  font-weight: 600;
  gap: 12px;
}
.np .num {
  width: 90px;
  font-size: 20px;
  font-weight: 650;
  padding: 0;
}
.np .wd {
  width: 230px;
}
.np .wd::placeholder {
  font-size: 16px;
  font-weight: 400;
  color: var(--muted);
}
.np .row {
  justify-content: center;
  margin-top: 6px;
}
.calc s {
  text-decoration-color: var(--red);
  text-decoration-thickness: 3px;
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
.wb:hover {
  background: #ffffff22;
}
#gloss {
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
#gloss dl {
  margin: 12px 0;
  display: grid;
}
#gloss dl div {
  padding: 10px 0;
  border-top: 1px solid var(--line);
}
#gloss dt {
  font-weight: 700;
  color: var(--navy);
}
#gloss dd {
  margin: 0;
}
@media (max-width: 600px) {
  .np label {
    grid-template-columns: 150px auto;
    font-size: 17px;
  }
  .np .wd {
    width: 190px;
  }
}

.ctr {
  text-align: center;
}
.sb.lit {
  padding: 0 6px;
  margin-left: 3px;
}
.wy {
  display: grid;
  gap: 18px;
}
.wl {
  display: grid;
  gap: 8px;
  font-size: 18px;
  font-weight: 600;
  max-width: 680px;
  width: 100%;
  margin: auto;
}
.wl[hidden] {
  display: none;
}
.wl textarea {
  font: inherit;
  font-weight: 400;
  font-size: 18px;
  line-height: 1.45;
  padding: 12px;
  border: 2px solid var(--box);
  border-radius: 10px;
  resize: vertical;
  width: 100%;
}
.cmp {
  background: var(--pale);
  border: 1.5px solid var(--box);
  border-radius: 12px;
  padding: 14px 18px;
  max-width: 680px;
  text-align: left;
  font-size: 18px;
}
.cmp b {
  display: block;
  margin-bottom: 4px;
  color: var(--navy);
}
.tell .yes {
  font-size: 18px;
  max-width: 680px;
}
.tell small {
  font-size: 15px;
  color: var(--muted);
}
.wb0 {
  justify-items: center;
  text-align: center;
}
.wb0 p {
  font-size: 19px;
}
.wb0 .row {
  justify-content: center;
}
@media (max-width: 860px) {
  .flow.plain {
    gap: 12px;
  }
  .flow.plain .work2 {
    gap: 8px;
    padding-right: 0;
  }
  .flow.plain .lab {
    font-size: 14px;
  }
}
.goal {
  background: var(--greenbg);
  border-radius: 10px;
  padding: 12px 18px;
  font-size: 18px;
}
.wb[aria-pressed="true"] {
  background: #fff;
  color: var(--navy);
}
#slow {
  margin-left: auto;
}
#slow + #words {
  margin-left: 0;
}
/* On a phone the question stays at the top while you answer, and long captions scroll. */
@media (max-width: 860px) {
  #stage {
    padding-top: 0;
  }
  #stage > div {
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding-top: 14px;
  }
  #stage > div > * {
    flex: none;
  }
  #stage .next {
    align-self: flex-end;
  }
  .wy {
    display: flex;
    flex-direction: column;
  }
  #stage h2,
  #stage .qline {
    position: sticky;
    top: 0;
    z-index: 4;
    background: #fff;
    padding: 8px 0;
    font-size: 19px;
    line-height: 1.3;
  }
  #stage h2:has(~ .qline) {
    position: static;
  }
  #stage .qline {
    font-size: 17px;
  }
  #stage {
    scroll-padding-top: 96px;
  }
  #pv .voice {
    display: flex;
    align-items: center;
  }
  #pv .av {
    display: none;
  }
  #pv p {
    flex: 1;
    max-height: 6.2em;
    overflow: auto;
  }
}
@media (max-width: 860px) {
  .flow .ln.wait {
    display: none;
  }
}

/* BCA table */
.bca {
  border-collapse: separate;
  border-spacing: 0;
  margin: auto;
  width: auto;
  font-size: 22px;
  font-variant-numeric: tabular-nums;
  background: #fff;
}
.bca th,
.bca td {
  padding: 8px 14px;
  text-align: center;
  border: 0;
  border-bottom: 1.5px solid var(--line);
  min-width: 112px;
  background: none;
}
.bca tbody tr:nth-child(even) {
  background: none;
}
.bca thead th {
  font-size: 22px;
  font-weight: 700;
  white-space: nowrap;
  position: relative;
  border-bottom: 3px solid var(--navy);
  color: var(--ink);
}
.bca thead small {
  display: block;
  font-size: 14px;
  font-weight: 500;
  color: var(--muted);
}
.bca i {
  font-style: normal;
}
.bca thead th::before {
  content: attr(data-op);
  position: absolute;
  left: -9px;
  bottom: 8px;
  width: 18px;
  color: var(--muted);
  font-weight: 700;
}
.bca .know {
  color: var(--navy);
  background: #e4eef8;
}
.bca .want {
  color: var(--greenink);
  background: #e2f5e8;
}
.bca thead .off {
  color: var(--muted);
}
.bca tbody th {
  min-width: 0;
  text-align: left;
  padding-left: 4px;
  height: 62px;
  white-space: nowrap;
  color: var(--navy);
}
.bca tbody th small {
  margin-left: 8px;
  font-size: 14px;
  font-weight: 500;
  color: var(--muted);
}
.bca .num {
  width: 86px;
  height: 46px;
  font-size: 20px;
}
.bca .hot td,
.bca .hot th {
  border-bottom-color: var(--navy);
}
.bca .ok {
  color: var(--greenink);
}
.bca .fix {
  background: var(--goldbg);
  border-radius: 6px;
  padding: 2px 8px;
}
.bca .was {
  color: var(--red);
  font-size: 17px;
}
.jn {
  position: relative;
  display: grid;
  gap: 46px;
}
.rl .num {
  width: 66px;
  height: 42px;
  font-size: 20px;
  margin: 3px 0;
}
.rl {
  font-size: clamp(17px, 2vw, 22px);
}
.paper .bca {
  margin: 0;
  font-size: 18px;
}
.paper .bca th,
.paper .bca td {
  padding: 4px 10px;
  min-width: 92px;
}
.paper .bca thead th {
  font-size: 18px;
}
.paper .bca tbody th {
  height: 44px;
}
.paper .bca .hole {
  display: inline-block;
  width: 64px;
  height: 32px;
  border: 2px dashed var(--box);
  border-radius: 7px;
  vertical-align: middle;
}
.paper .bca .hole.v {
  background: #fff;
}
.paper u sup {
  font-size: 11px;
  color: var(--muted);
  display: block;
  line-height: 1;
  text-align: left;
}
.paper .ti:not(.num) {
  width: 118px;
  height: 34px;
  font: inherit;
  font-size: 16px;
  border: 0;
  border-bottom: 2px solid var(--ink);
  background: #fff;
  padding: 0 4px;
}
.paper .ti.num {
  width: 58px;
  height: 40px;
  font-size: 18px;
}
.paper sup {
  font-size: 11px;
  color: var(--muted);
}
.mok {
  background: #c4ecd2 !important;
}
.you {
  color: var(--red);
  text-decoration: line-through;
  margin-right: 4px;
}
.ty {
  justify-self: start;
  align-self: flex-start;
}
.skip {
  justify-self: end;
  align-self: flex-end;
}
.b[hidden] {
  display: none;
}
#stage > div {
  display: flex;
  flex-direction: column;
  justify-content: center;
}
#stage > div > * {
  flex: none;
}
#stage .next {
  align-self: flex-end;
}
.wb0 {
  align-items: center;
}
.wy {
  display: flex;
  flex-direction: column;
}
#stage h2,
#stage .qline {
  position: sticky;
  top: -20px;
  z-index: 4;
  background: #fff;
  padding: 6px 0;
}
#stage h2:has(~ .qline) {
  position: static;
}
#stage {
  scroll-padding-top: 70px;
}
@media (max-width: 860px) {
  #stage h2,
  #stage .qline {
    top: 0;
  }
  .bca {
    font-size: 18px;
    width: 100%;
    table-layout: fixed;
  }
  .bca th,
  .bca td {
    min-width: 0;
    padding: 6px 3px;
  }
  .bca thead th {
    font-size: 17px;
  }
  .bca thead small {
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .bca tbody th {
    padding-left: 0;
  }
  .bca tbody th small,
  .bca.four tbody th small {
    display: none;
  }
  .bca th:first-child {
    width: 26px;
  }
  .bca .num {
    width: 100%;
    max-width: 74px;
    font-size: 17px;
    padding: 0;
  }
  .bca.four thead th {
    font-size: 15px;
  }
  .bca thead th::before {
    left: -6px;
    width: 12px;
    font-size: 14px;
  }
  .jn {
    gap: 40px;
  }
  .rl {
    gap: 6px;
    font-size: 16px;
  }
  .paper .bca th,
  .paper .bca td {
    min-width: 0;
    padding: 4px 2px;
  }
  .paper .bca .hole {
    width: 46px;
  }
  .rl .num {
    width: 52px;
  }
}
@media (min-width: 861px) and (max-height: 760px) {
  #stage {
    padding: 10px 20px;
  }
  #stage h2,
  #stage .qline {
    top: -10px;
  }
  #stage > div {
    gap: 12px;
  }
  #stage h2 {
    font-size: 24px;
  }
  .voice {
    min-height: 68px;
    padding: 8px 20px;
  }
  .ing {
    padding: 6px 14px;
  }
  .gs,
  .pic3 {
    gap: 6px;
  }
  .ln {
    padding-block: 8px;
  }
  .bca th,
  .bca td {
    padding: 5px 14px;
  }
  .bca tbody th {
    height: 52px;
  }
  .jn {
    gap: 36px;
  }
}
/* the way forward is always on screen */
#stage > div > *,
.wy > * {
  margin-block: 0;
}
#stage .next,
#stage .duo {
  position: sticky;
  bottom: -6px;
  z-index: 6;
  flex: none;
  align-self: flex-end;
}
#stage .next {
  box-shadow: 0 0 0 6px #fff;
}
.duo {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  justify-content: flex-end;
  background: #fff;
  padding: 4px 0;
}
#stage .duo .next {
  position: static;
  margin: 0;
  box-shadow: none;
}
#stage .tell,
#stage .yes {
  scroll-margin-bottom: 74px;
}
.flow.plain {
  gap: 14px;
}
#stage .qline {
  max-width: none;
  width: 100%;
}
.tw {
  white-space: nowrap;
}
@media (max-width: 600px) {
  .rec.food {
    flex-wrap: nowrap;
    gap: 5px;
  }
}
@media (max-width: 860px) {
  .paper .ti:not(.num) {
    width: 98px;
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
