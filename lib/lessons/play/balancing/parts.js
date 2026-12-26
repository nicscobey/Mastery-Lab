// What balancing equations teaches, part by part. The end questions are on the
// server (lib/lessons/balancing/questions.ts).
import { T } from "../steps/chem-text";
import { dia, gone, mol, molRow, react, scene, wrongRight } from "../steps/pictures";
import { big, counts, guided, isBal, solo, start, watch } from "../steps/solve";
import { countTable } from "../steps/widgets";

/** The quick check for the counting part. */
const jump = [
  {
    h: "How many atoms of each element?",
    eq: "2Ca(NO3)2",
    st: [
      {
        w: "fill",
        sk: "paren",
        html: "#0 {Ca} &nbsp; #1 {N} &nbsp; #2 {O}",
        nm: ["Ca", "N", "O"],
        a: [2, 4, 12],
        labels: ["Ca atoms", "N atoms", "O atoms"],
        why: "Ca: 2. N: 2 × 2 = 4. O: 2 × 3 × 2 = 12.",
        sum: "2 {Ca}, 4 {N}, 12 {O}",
      },
    ],
  },
  {
    h: "How many O atoms are on this side?",
    eq: "3SO2 + 5H2O",
    st: [
      {
        w: "fill",
        sk: "two",
        html: "#0 {O} atoms",
        a: [11],
        labels: ["O atoms"],
        why: "3 × 2 = 6 in {SO2}, and 5 in {H2O}. That's 6 + 5 = <b>11</b>.",
        sum: "6 + 5 = <b>11</b>",
      },
    ],
  },
];
export const PARTS = [
  {
    name: "Matter",
    items: [
      {
        h: "Something is wrong with this equation",
        cap: "<b>Today's goal:</b> make both sides of an equation match.<br>Left: 1 C and <b>3 O</b>. Right: 1 C and <b>2 O</b>. Where did an O atom go?",
        say: "Carbon monoxide reacts with oxygen and makes carbon dioxide. Count the atoms. There are three oxygens on the left, but only two on the right. One oxygen atom is missing, and atoms can't just disappear.",
        fig: () =>
          molRow(
            [
              ["CO", 1],
              ["O2", 1],
            ],
            [["CO2", 1]],
            `<div class="mg"><div>${gone}</div><b class="rd">missing</b></div>`,
          ),
      },
      {
        h: "What really happens: every atom gets used",
        cap: 'Press React, and follow the atoms.<span class="after" hidden><br>2 C and 4 O before. <b>2 C and 4 O after.</b></span>',
        say: "In real life, two carbon monoxide molecules react with one oxygen molecule. Press React, and follow the atoms.",
        fig: () => scene("co"),
        on: react(
          "Two carbon dioxide molecules, and nothing left over. The atoms only got rearranged. There are two carbons and four oxygens before, and the same after. So the equation is balanced.",
        ),
      },
      {
        h: "Matter can't be created or destroyed",
        cap: 'This is the <b class="tm">Law of Conservation of Matter</b>.<br>An equation is a model of a reaction, so it has to show the same atoms <b>before and after</b>. That also means the total mass stays the same.',
        say: "This is the law of conservation of matter. Matter can't be created or destroyed in a physical or chemical change. So the reactants, on the left, and the products, on the right, must have the same number of each kind of atom.",
        fig: () =>
          dia(
            [
              { l: "Reactants", t: "[a.cat|2 {C}] &nbsp; [b.new1|4 {O}]" },
              { l: "Products", t: "[c.cat|2 {C}] &nbsp; [d.new1|4 {O}]" },
            ],
            "a>c b>d",
          ),
      },
      {
        skill: "coef",
        in: "Before the next part, read this formula. The big number in front is the coefficient. It tells how many molecules. The small number is the subscript. It tells how many atoms are in one molecule. Use the picture.",
        v: [
          {
            h: "What do the two numbers in {2CO2} mean?",
            fig: () =>
              `<div class="mrow"><div class="mg"><div>${mol("CO2").repeat(2)}</div></div></div>${dia(
                [
                  { l: "", t: "[a.num1|2]{CO}[b.cat.j|<sub>2</sub>]" },
                  { l: "", t: "[c.num1|coefficient] &nbsp; [d.cat|subscript]" },
                ],
                "a>c:gold b>d",
              )}`,
            st: [
              {
                w: "pick",
                sk: "coef",
                lab: "1",
                ask: "The coefficient, the big 2, means:",
                opts: ["2 molecules", "2 atoms in each molecule"],
                a: 0,
                why: "The <b>coefficient</b> is in front, and counts whole molecules. The picture shows <b>2 molecules</b>.",
                sum: "Coefficient 2: <b>2 molecules</b>",
              },
              {
                w: "pick",
                sk: "coef",
                lab: "2",
                ask: "The subscript, the small 2, means:",
                opts: ["2 molecules", "2 O atoms in each molecule", "2 C atoms in each molecule"],
                a: 1,
                why: "A <b>subscript</b> goes with the element right before it. So each molecule has <b>2 O atoms</b>.",
                sum: "Subscript 2: <b>2 O atoms in each molecule</b>",
                miss: ["That's the big 2 in front.", , "The small 2 comes right after the O, so it counts O."],
              },
            ],
            yes: "No subscript after C means there's 1 C.",
          },
          {
            h: "What do the two numbers in {3SO2} mean?",
            fig: () => `<div class="mrow"><div class="mg"><div>${mol("SO2").repeat(3)}</div></div></div>`,
            st: [
              {
                w: "pick",
                sk: "coef",
                lab: "1",
                ask: "The coefficient 3 means:",
                opts: ["3 O atoms", "3 S atoms in each molecule", "3 molecules"],
                a: 2,
                why: "The <b>coefficient</b> counts whole molecules: <b>3 molecules</b>.",
                sum: "Coefficient 3: <b>3 molecules</b>",
              },
              {
                w: "pick",
                sk: "coef",
                lab: "2",
                ask: "The subscript 2 means:",
                opts: ["2 O atoms in each molecule", "2 molecules"],
                a: 0,
                why: "The <b>subscript</b> comes right after O, so each molecule has <b>2 O atoms</b>.",
                sum: "Subscript 2: <b>2 O atoms in each molecule</b>",
              },
            ],
          },
        ],
      },
    ],
  },
  {
    name: "Count",
    jump,
    items: [
      {
        h: "Multiply the coefficient by the subscript",
        cap: "3 molecules, with 2 O atoms in each one, is <b>6 O atoms</b>.<br>C has no subscript, so that's 1: 3 × 1 = <b>3 C atoms</b>.",
        say: "To balance, you have to count atoms. Multiply the coefficient by the subscript. Three molecules, with two oxygens in each, makes six oxygens. If there's no subscript, it's one.",
        fig: () =>
          dia(
            [
              { l: "", t: "[a.num1|3]{CO}[b.cat.j|<sub>2</sub>]" },
              { l: "How many O?", t: "[c.num1|3] × [d.cat|2] = <b>6 {O}</b>" },
            ],
            "a>c:gold b>d",
          ),
      },
      {
        h: "A subscript outside parentheses multiplies everything inside",
        cap: "The 2 outside means there are two {NO3} groups in each {Mg(NO3)2}.<br>N: 2 × 1 × 2 = <b>4</b>. &nbsp; Mg is outside the parentheses: 2 × 1 = <b>2</b>.",
        say: "With parentheses, there are three numbers to multiply. The coefficient, the subscript next to the oxygen, and the subscript outside the parentheses. Two, times three, times two, is twelve oxygens. The magnesium is outside the parentheses, so that last two doesn't touch it.",
        fig: () =>
          dia(
            [
              { l: "", t: "[a.num1|2]{Mg(NO}[b.cat.j|<sub>3</sub>]{)}[e.new1.j|<sub>2</sub>]" },
              { l: "How many O?", t: "[c.num1|2] × [d.cat|3] × [f.new1|2] = <b>12 {O}</b>" },
            ],
            "a>c:gold b>d e>f:green",
          ),
      },
      {
        skill: "paren",
        in: "Your turn. Count every element. Go one element at a time.",
        v: [
          {
            h: "Count the atoms in {2Al(NO3)3}",
            st: [
              counts(
                "2Al(NO3)3",
                [
                  ["Al", 2],
                  ["N", 6],
                  ["O", 18],
                ],
                "Al: <b>2</b>. N: 2 × 1 × 3 = <b>6</b>. O: 2 × 3 × 3 = <b>18</b>.",
                (v) =>
                  v[2] === 6
                    ? "For O, use the 3 outside the parentheses too."
                    : v[2] === 9
                      ? "For O, multiply by the coefficient 2 as well."
                      : v[0] === 6
                        ? "Al is outside the parentheses, so the last 3 doesn't touch it."
                        : v[1] === 2 || v[1] === 3
                          ? "For N, multiply the coefficient 2 by the 3 outside the parentheses."
                          : "",
              ),
            ],
          },
          {
            h: "Count the atoms in {3Ca(OH)2}",
            st: [
              counts(
                "3Ca(OH)2",
                [
                  ["Ca", 3],
                  ["O", 6],
                  ["H", 6],
                ],
                "Ca: <b>3</b>. O: 3 × 1 × 2 = <b>6</b>. H: 3 × 1 × 2 = <b>6</b>.",
                (v) =>
                  v[1] === 3 || v[1] === 2
                    ? "The 2 outside the parentheses goes with both O and H. Multiply it by the coefficient 3."
                    : v[0] === 6
                      ? "Ca is outside the parentheses, so the 2 doesn't touch it."
                      : "",
              ),
            ],
          },
        ],
      },
      {
        h: "If an element is in two places, add",
        cap: "Count each substance first. Then add them.",
        say: "Sometimes the same element is in two substances on the same side. Oxygen does this a lot. Count each one, and then add. Six in the carbon dioxide, plus two in the water, is eight.",
        fig: () =>
          dia(
            [
              { l: "", t: "[a.cat|{3CO2}] + [b.new1|{2H2O}]" },
              { l: "How many O?", t: "[c.cat|3 × 2 = 6] + [d.new1|2 × 1 = 2] &nbsp;→&nbsp; <b>8 {O}</b>" },
            ],
            "a>c b>d:green",
          ),
      },
      {
        skill: "two",
        in: "Count the oxygen on this side. Do each substance first, then add.",
        v: [
          {
            h: "How many O atoms are in {2CO2 + 4H2O}?",
            st: [
              {
                w: "fill",
                sk: "two",
                html: '<span class="cof">#0 from {CO2}</span> + <span class="cof">#1 from {H2O}</span> = <span class="cof">#2 {O}</span>',
                a: [4, 4, 8],
                labels: ["O from CO2", "O from H2O", "O in all"],
                why: "{CO2}: 2 × 2 = 4. {H2O}: 4 × 1 = 4. Together: <b>8</b>.",
                hint: "Multiply the coefficient by the subscript for O. No subscript means 1.",
                sum: "4 + 4 = <b>8 O</b>",
                miss: ([a, b]) =>
                  b === 8
                    ? "In {H2O}, the 2 goes with H. O has no subscript, so it's 1."
                    : a === 2
                      ? "Each {CO2} has 2 O, and there are 2 of them."
                      : "",
              },
            ],
          },
          {
            h: "How many O atoms are in {4CO2 + 3H2O}?",
            st: [
              {
                w: "fill",
                sk: "two",
                html: '<span class="cof">#0 from {CO2}</span> + <span class="cof">#1 from {H2O}</span> = <span class="cof">#2 {O}</span>',
                a: [8, 3, 11],
                labels: ["O from CO2", "O from H2O", "O in all"],
                why: "{CO2}: 4 × 2 = 8. {H2O}: 3 × 1 = 3. Together: <b>11</b>.",
                hint: "Multiply the coefficient by the subscript for O. No subscript means 1.",
                sum: "8 + 3 = <b>11 O</b>",
                miss: ([, b]) => (b === 6 ? "In {H2O}, the 2 goes with H. O has no subscript, so it's 1." : ""),
              },
            ],
          },
        ],
      },
    ],
  },
  {
    name: "Check",
    items: [
      {
        h: "Balanced means every element matches",
        cap: "<b>H is in two products</b>, so add: 2 + 2 = 4. Every row matches, so this equation is <b>balanced</b>.",
        say: "To check an equation, make a table. Count each element in the reactants, and in the products. If every row matches, it's balanced. If even one row doesn't match, it isn't.",
        fig: () => `${big("Na + H2O -> NaOH + H2", [2, 2, 2, 1])}${countTable("Na + H2O -> NaOH + H2", [2, 2, 2, 1])}`,
      },
      {
        skill: "check",
        in: "Fill in the table. Then decide.",
        v: [
          {
            h: "Is this equation balanced?",
            eq: "2PbS + 3O2 -> 2PbO + SO2",
            st: [
              {
                w: "table",
                sk: "check",
                lab: "1",
                ask: "Count each element on both sides.",
                els: [
                  ["Pb", 2, 2],
                  ["S", 2, 1],
                  ["O", 6, 4],
                ],
                why: "Pb: 2 and 2. S: 2 and 1. O: 3 × 2 = 6 on the left, and 2 + 2 = 4 on the right.",
                hint: "Multiply each coefficient by the subscript. O is in two products, so add.",
                sum: "Pb 2 and 2, S 2 and 1, O 6 and 4",
              },
              isBal(1, "S has 2 and 1, and O has 6 and 4. They don't match, so it's <b>not balanced</b>."),
            ],
            yes: "One row that doesn't match is enough.",
          },
          {
            h: "Is this equation balanced?",
            eq: "C3H4 + 4O2 -> 3CO2 + 2H2O",
            st: [
              {
                w: "table",
                sk: "check",
                lab: "1",
                ask: "Count each element on both sides.",
                els: [
                  ["C", 3, 3],
                  ["H", 4, 4],
                  ["O", 8, 8],
                ],
                why: "C: 3 and 3. H: 4 and 2 × 2 = 4. O: 4 × 2 = 8 on the left, and 6 + 2 = 8 on the right.",
                hint: "Multiply each coefficient by the subscript. O is in two products, so add.",
                sum: "C 3 and 3, H 4 and 4, O 8 and 8",
              },
              isBal(0, "Every element matches, so it's <b>balanced</b>."),
            ],
          },
        ],
      },
    ],
  },
  {
    name: "Change",
    items: [
      {
        h: "Change the coefficient, never the subscript",
        cap: "One small number makes a different substance. {CO} is a poisonous gas. {CO2} is what you breathe out.<br>In the same way, {H2O} is water, but {H2O2} is hydrogen peroxide.",
        say: "If an equation isn't balanced, you can only change the coefficients. A subscript is part of the formula, so changing it makes a different substance. Carbon monoxide is poisonous. Carbon dioxide is in every breath you let out. A coefficient just means more of the same substance.",
        fig: () =>
          `<div class="two2"><div><b class="gd">Change the coefficient</b><div class="mrow">${mol("CO")}<span class="arr">→</span>${mol("CO").repeat(2)}</div><p>${T("{CO} to {2CO}: more of the <b>same</b> substance")}</p></div><div><b class="rd">Change the subscript</b><div class="mrow">${mol("CO")}<span class="arr">→</span>${mol("CO2")}</div><p>${T("{CO} to {CO2}: a <b>different</b> substance")}</p></div></div>`,
      },
      {
        skill: "sub",
        in: "Here's a common mistake. Sam made the atoms match, but not in a way that's allowed. Find what Sam changed.",
        v: [
          {
            h: "Sam balanced {CO + O2 -> CO2} like this",
            fig: () =>
              `<div class="sol wrong"><div class="dl hd"><b>Sam's work</b></div><div class="dl">${T("<b>{CO + O2 -> CO3}</b>")}</div><div class="dl"><span>${T("1 C and 3 O on both sides!")}</span></div></div>`,
            st: [
              {
                w: "pick",
                sk: "sub",
                lab: "1",
                ask: "What did Sam change?",
                opts: ["A coefficient", "A subscript"],
                a: 1,
                why: "Sam changed {CO2} to {CO3}. The small 2 became a 3, so it's a <b>subscript</b>.",
                sum: "Sam changed a <b>subscript</b>.",
              },
              {
                w: "pick",
                sk: "sub",
                lab: "2",
                ask: "Why isn't that allowed?",
                opts: ["The atoms don't match", "{CO3} is a different substance", "Coefficients must be even"],
                a: 1,
                why: "The reaction makes {CO2}. A new subscript makes it <b>a different substance</b>.",
                sum: "{CO3} is <b>a different substance</b>.",
                miss: ["They do match. But the formula isn't the real product anymore.", , "Any whole number is fine for a coefficient."],
              },
            ],
            yes: "The right way is {2CO + O2 -> 2CO2}.",
          },
          {
            h: "Mia balanced {H2 + O2 -> H2O} like this",
            fig: () =>
              `<div class="sol wrong"><div class="dl hd"><b>Mia's work</b></div><div class="dl">${T("<b>{H2 + O2 -> H2O2}</b>")}</div></div>`,
            st: [
              {
                w: "pick",
                sk: "sub",
                ask: "What went wrong?",
                opts: ["Mia changed a subscript, so it isn't water anymore", "Mia forgot to count H", "Nothing. It's right"],
                a: 0,
                why: "{H2O2} is hydrogen peroxide. Mia changed <b>a subscript</b>, so it's a different substance.",
                sum: "A new <b>subscript</b> made a different substance.",
                miss: [, "H does match: 2 and 2.", "The atoms match, but the product was water, and {H2O2} isn't water."],
              },
            ],
          },
        ],
      },
      {
        skill: "bal",
        in: "Now do one with pictures. Each press of plus adds a whole molecule. Start with sulfur. There are two on the left, and one on the right, so add a sulfur dioxide. Then add oxygen molecules until every row matches.",
        v: [
          {
            h: "Press + to balance it",
            st: [
              {
                w: "pics",
                sk: "bal",
                ask: "First match S by adding {SO2}. Then match O by adding {O2}.",
                L: "CS2 + O2 -> CO2 + SO2",
                a: [1, 3, 1, 2],
                hint: "Look for the red rows. Fix S first, then O.",
                why: "2 S on the left need {2SO2}. Then O is 2 + 4 = 6 on the right, so you need {3O2}.",
                sum: "{CS2 + 3O2 -> CO2 + 2SO2}",
              },
            ],
            yes: "You never touched a subscript.",
          },
          {
            h: "Press + to balance it",
            st: [
              {
                w: "pics",
                sk: "bal",
                ask: "O is 3 on the left and 2 on the right. Add one {NO2}. Then fix N.",
                L: "NO + O2 -> NO2",
                a: [2, 1, 2],
                hint: "With {2NO2}, there are 2 N on the right. So how many {NO} do you need?",
                why: "{2NO2} has 2 N and 4 O. {2NO + O2} has 2 N and 4 O too.",
                sum: "{2NO + O2 -> 2NO2}",
              },
            ],
          },
        ],
      },
    ],
  },
  {
    name: "Four steps",
    jump: [
      {
        h: "Balance this equation",
        st: [
          solo(
            "Type every coefficient.",
            "Al + MnO2 -> Mn + Al2O3",
            [4, 3, 3, 2],
            "O is 2 and 3, so make 6: {3MnO2} and {2Al2O3}. Then fix Mn and Al.",
          ),
        ],
      },
    ],
    items: [
      {
        h: "Four steps to balance an equation",
        cap: "<b>H and O often come last</b>, because they're usually in the most substances.",
        say: "Without pictures, use four steps. Count the atoms. Choose where to start. That's an element that's in the fewest substances, so save hydrogen and oxygen for last. Then change one coefficient at a time, and recheck after each change. Last, verify that everything matches.",
        fig: () =>
          `<ol class="fs"><li><b>Count</b> the atoms of each element on both sides.</li><li><b>Choose</b> where to start: an element in the fewest substances. Leave H and O for last.</li><li><b>Change</b> one coefficient at a time. Never a subscript. <b>Recheck</b> after each change.</li><li><b>Verify:</b> count again. Use the smallest whole numbers.</li></ol>`,
      },
      watch("Watch one: chromium and oxygen", "Cr + O2 -> Cr2O3", [
        {
          s: 1,
          c: [1, 1, 1],
          t: "Cr is 1 and 2. O is 2 and 3. Nothing matches yet.",
          say: "Let's watch one. Step one, count. Chromium is one and two. Oxygen is two and three. Nothing matches yet.",
        },
        {
          s: 2,
          c: [1, 1, 1],
          hi: "Cr",
          t: "Each element is in 2 substances, so it's a tie. Leave O for last, and <b>start with Cr</b>.",
          say: "Step two, choose where to start. Both elements are in two substances, so it's a tie. We leave oxygen for last, so start with chromium.",
        },
        {
          s: 3,
          c: [2, 1, 1],
          on: [0],
          hi: "Cr",
          t: "There are 2 Cr on the right, so write a 2 in front of Cr.",
          say: "Step three, change a coefficient. There are two chromiums on the right, so put a two in front of chromium on the left. Now chromium matches.",
        },
        {
          s: 3,
          c: [2, 3, 2],
          on: [1, 2],
          hi: "O",
          t: "O is 2 and 3. Count up by 2s: 2, 4, <b>6</b>. By 3s: 3, <b>6</b>. Both reach <b>6</b>, so make 6 on each side.",
          d: [
            [
              { l: "Left", t: "6 ÷ [a.cat|2] = [b.num1|3]{O2}" },
              { l: "Right", t: "6 ÷ [c.cat|3] = [d.num1|2]{Cr2O3}" },
            ],
            "",
          ],
          say: "Now oxygen. It comes in twos on the left, and in threes on the right. Two and three both go into six, so make six on each side. Six divided by two is three. Six divided by three is two.",
        },
        {
          s: 3,
          c: [4, 3, 2],
          on: [0],
          hi: "Cr",
          t: "<b>Recheck:</b> {2Cr2O3} has 4 Cr now, so Cr stopped matching. Change its 2 to a 4.",
          d: [
            [
              { l: "", t: "[a.num1|2]{Cr}[b.cat.j|<sub>2</sub>]{O3}" },
              { l: "", t: "[c.num1|2] × [d.cat|2] = <b>4 {Cr}</b>" },
            ],
            "a>c:gold b>d",
          ],
          say: "Always recheck. That two in front of the product also doubled the chromium. Now there are four on the right. So change the chromium on the left to four.",
        },
        {
          s: 4,
          c: [4, 3, 2],
          t: "Verify: 4 Cr and 6 O on both sides. No number goes into 4, 3 and 2 except 1, so these are the smallest.",
          say: "Step four, verify. Four chromiums and six oxygens on both sides. And you can't divide four, three and two by the same number, so these are the smallest whole numbers. Done.",
        },
      ]),
      {
        h: "A common mistake: numbers that aren't the smallest",
        cap: "If every coefficient can be divided by the same number, <b>divide</b>. The ratio stays the same.",
        say: "Here's a common mistake. Ana's atoms all match, but every coefficient is even. So divide them all by two. A coefficient of one isn't written.",
        fig: () =>
          wrongRight(
            "Ana",
            ["{8Cr + 6O2 -> 4Cr2O3}", '<span class="bad">It matches, so I\'m done.</span>'],
            ["{8Cr + 6O2 -> 4Cr2O3}", "Divide by 2: <b>{4Cr + 3O2 -> 2Cr2O3}</b>"],
          ),
      },
      {
        skill: "start",
        in: "Now let's do one together, one step at a time. The table counts for you. First, choose where to start: an element in the fewest substances, that isn't hydrogen or oxygen.",
        v: [
          guided(
            "Balance it, one step at a time",
            "Na2CO3 + HCl -> NaCl + H2O + CO2",
            [
              start(["{H}", "{Na}", "{O}"], 1, "{Na} is in only 2 substances: {Na2CO3} and {NaCl}. O is in 3, and H and O come last.", [
                "Leave H and O for last. Look for an element that isn't H or O.",
                ,
                "O is in 3 substances: {Na2CO3}, {H2O} and {CO2}. Leave it for last.",
              ]),
              {
                k: [2],
                to: [1, 1, 2, 1, 1],
                hi: "Na",
                ask: "There are 2 Na on the left. How many {NaCl} do you need?",
                why: "Each {NaCl} has 1 Na. To get 2 Na, you need <b>2</b>.",
                bad: { 1: "That leaves 1 Na on the right, and there are 2 on the left.", 3: "The 3 is a subscript for O. Look at Na." },
              },
              {
                k: [1],
                to: [1, 2, 2, 1, 1],
                hi: "Cl",
                ask: "Recheck. That changed Cl too. How many {HCl} do you need now?",
                why: "{2NaCl} has 2 Cl, and each {HCl} has 1. So you need <b>2</b>.",
                bad: { 1: "There are 2 Cl on the right now." },
              },
            ],
            { yes: "H and O matched on their own. Verify: 2 Na, 1 C, 3 O, 2 H and 2 Cl on both sides." },
          ),
          guided(
            "Balance it, one step at a time",
            "Ca3N2 + H2O -> Ca(OH)2 + NH3",
            [
              start(["{H}", "{O}", "{Ca}"], 2, "{Ca} is in only 2 substances, and H and O come last.", [
                "H is in 3 substances: {H2O}, {Ca(OH)2} and {NH3}. Leave it for last.",
                "Leave H and O for last.",
              ]),
              {
                k: [2, 3],
                to: [1, 1, 3, 2],
                hi: "Ca",
                ask: "{Ca3N2} has 3 Ca and 2 N. How many {Ca(OH)2} and {NH3}?",
                why: "3 Ca need <b>3</b> {Ca(OH)2}, and 2 N need <b>2</b> {NH3}.",
                bad: { 1: "There are 3 Ca on the left, and each {Ca(OH)2} has 1.", 2: "You have them switched. Ca is 3, and N is 2." },
              },
              {
                k: [1],
                to: [1, 6, 3, 2],
                hi: "O",
                ask: "Now there are 3 × 2 = 6 O on the right. How many {H2O}?",
                why: "Each {H2O} has 1 O, so you need <b>6</b>.",
                bad: { 3: "The 2 outside the parentheses goes with O too: 3 × 2 = 6 O." },
              },
            ],
            { yes: "Verify: 3 Ca, 2 N, 12 H and 6 O on both sides." },
          ),
        ],
      },
      {
        skill: "lcm",
        in: "This one needs the trick for oxygen. Make both sides equal the smallest number that both counts go into. Then recheck.",
        v: [
          guided(
            "Balance {Bi2O3 + C -> Bi + CO2}",
            "Bi2O3 + C -> Bi + CO2",
            [
              {
                k: [2],
                to: [1, 1, 2, 1],
                hi: "Bi",
                sk: "bal",
                ask: "Start with Bi. There are 2 on the left. How many on the right?",
                why: "2 Bi on the left need <b>2</b> Bi on the right.",
                bad: { 3: "The 3 goes with O. Look at Bi." },
              },
              {
                k: [0, 3],
                to: [2, 1, 2, 3],
                hi: "O",
                sk: "lcm",
                ask: "Now O. It's 3 and 2, so make 6 on each side. Which two coefficients give 6?",
                why: "6 ÷ 3 = <b>2</b> {Bi2O3}, and 6 ÷ 2 = <b>3</b> {CO2}.",
                bad: {
                  3: "You have them switched. {Bi2O3} has 3 O, so 3 × 3 would be 9.",
                  6: "6 is how many O atoms you need. Divide it by the subscript.",
                },
              },
              {
                k: [1, 2],
                to: [2, 3, 4, 3],
                hi: "Bi",
                sk: "lcm",
                ask: "Recheck. What do C and Bi need now?",
                why: "{3CO2} has 3 C, so you need <b>3</b> C. {2Bi2O3} has 4 Bi, so you need <b>4</b> Bi.",
                hint: "Look at the red rows. Count C on the right, and Bi on the left.",
                bad: { 1: "{3CO2} has 3 C on the right.", 2: "{3CO2} has 3 C on the right." },
              },
            ],
            { yes: "Verify: 4 Bi, 6 O and 3 C on both sides." },
          ),
          guided(
            "Balance {B + F2 -> BF3}",
            "B + F2 -> BF3",
            [
              {
                k: [1, 2],
                to: [1, 3, 2],
                hi: "F",
                sk: "lcm",
                ask: "B matches for now. F is 2 and 3, so make 6 on each side. Which two coefficients give 6?",
                why: "6 ÷ 2 = <b>3</b> {F2}, and 6 ÷ 3 = <b>2</b> {BF3}.",
                bad: {
                  2: "You have them switched. Each {F2} has 2 F, so 2 × 2 would be 4.",
                  6: "6 is how many F atoms you need. Divide it by the subscript.",
                },
              },
              {
                k: [0],
                to: [2, 3, 2],
                hi: "B",
                sk: "lcm",
                ask: "Recheck. What does B need now?",
                why: "{2BF3} has 2 B, so you need <b>2</b> B.",
                bad: { 1: "That was right before, but {2BF3} has 2 B now." },
              },
            ],
            { yes: "Verify: 2 B and 6 F on both sides." },
          ),
        ],
      },
    ],
  },
  {
    name: "Ions",
    jump: [
      {
        h: "Balance this equation",
        st: [
          solo(
            "Type every coefficient.",
            "Al(OH)3 + H2SO4 -> Al2(SO4)3 + H2O",
            [2, 3, 1, 6],
            "2 Al, then 3 {SO4}. The 6 OH join 6 H and make 6 {H2O}.",
            { units: ["SO4", "OH"], sk: "unit" },
          ),
        ],
      },
    ],
    items: [
      watch(
        "A polyatomic ion can count as one piece",
        "Na3PO4 + MgCl2 -> Mg3(PO4)2 + NaCl",
        [
          {
            s: 1,
            c: [1, 1, 1, 1],
            t: "{PO4} is on <b>both sides</b>, so it stayed together. Count {PO4} as one piece, not P and O.",
            say: "A polyatomic ion is a group of atoms that stays together, like phosphate. If it's the same on both sides, count the whole group as one piece. That's faster than counting phosphorus and oxygen.",
          },
          {
            s: 3,
            c: [1, 3, 1, 1],
            on: [1],
            hi: "Mg",
            t: "Start with Mg: 3 on the right, so write a 3 in front of {MgCl2}.",
            say: "Start with magnesium. There are three on the right, so you need three on the left.",
          },
          {
            s: 3,
            c: [2, 3, 1, 1],
            on: [0],
            hi: "PO4",
            t: "The 2 outside the parentheses means <b>2 {PO4}</b>. So write a 2 in front of {Na3PO4}.",
            d: [
              [
                { l: "", t: "{Mg3(PO4)}[a.num1.j|<sub>2</sub>]" },
                { l: "", t: "[b.num1|2] {Na3PO4}" },
              ],
              "a>b:gold",
            ],
            say: "Now phosphate. The two outside the parentheses means there are two phosphates on the right. So you need two on the left.",
          },
          {
            s: 3,
            c: [2, 3, 1, 6],
            on: [3],
            hi: "Na",
            t: "{2Na3PO4} has 6 Na, so write a 6 in front of {NaCl}. That fixes Cl too.",
            say: "Recheck sodium. Two times three is six, so you need six sodium chlorides. Look, that fixed the chlorine too.",
          },
          {
            s: 4,
            c: [2, 3, 1, 6],
            t: "Verify: 6 Na, 2 {PO4}, 3 Mg and 6 Cl on both sides.",
            say: "Verify. Every piece matches, and one of the coefficients is one, so these are the smallest whole numbers.",
          },
        ],
        ["PO4"],
      ),
      {
        skill: "unit",
        in: "Let's do one together. Phosphate and nitrate both stay together, so count each one as a piece.",
        v: [
          guided(
            "Balance it, piece by piece",
            "AgNO3 + K3PO4 -> Ag3PO4 + KNO3",
            [
              {
                k: [0],
                to: [3, 1, 1, 1],
                hi: "Ag",
                sk: "unit",
                ask: "Start with Ag. There are 3 on the right. How many {AgNO3}?",
                why: "Each {AgNO3} has 1 Ag, so you need <b>3</b>.",
                bad: { 1: "That's only 1 Ag. {Ag3PO4} has 3.", 4: "The 4 goes with O. Look at Ag." },
              },
              {
                k: [3],
                to: [3, 1, 1, 3],
                hi: "NO3",
                sk: "unit",
                ask: "Now there are 3 {NO3} on the left. How many {KNO3}?",
                why: "Each {KNO3} has 1 {NO3}, so you need <b>3</b>. That gives 3 K too.",
                bad: { 1: "That's only 1 {NO3}. There are 3 on the left now.", 9: "You counted O. Count {NO3} as one piece." },
              },
            ],
            { units: ["NO3", "PO4"], yes: "Verify: 3 Ag, 3 {NO3}, 3 K and 1 {PO4} on both sides." },
          ),
          guided(
            "Balance it, piece by piece",
            "Pb(NO3)2 + AlCl3 -> PbCl2 + Al(NO3)3",
            [
              {
                k: [0, 3],
                to: [3, 1, 1, 2],
                hi: "NO3",
                sk: "unit",
                ask: "{NO3} is 2 and 3, so make 6 on each side. Which two coefficients give 6?",
                why: "6 ÷ 2 = <b>3</b> {Pb(NO3)2}, and 6 ÷ 3 = <b>2</b> {Al(NO3)3}.",
                bad: {
                  2: "You have them switched. 2 × 2 is only 4 {NO3}.",
                  6: "6 is how many {NO3} you need. Divide it by the subscript outside.",
                },
              },
              {
                k: [1, 2],
                to: [3, 2, 3, 2],
                hi: "Pb",
                sk: "unit",
                ask: "Recheck. What do {AlCl3} and {PbCl2} need?",
                why: "{2Al(NO3)3} has 2 Al, so <b>2</b> {AlCl3}. {3Pb(NO3)2} has 3 Pb, so <b>3</b> {PbCl2}.",
                bad: { 1: "There are 2 Al on the right now.", 3: "You have them switched. Match Al with Al, and Pb with Pb." },
              },
            ],
            { units: ["NO3"], yes: "Verify: 3 Pb, 6 {NO3}, 2 Al and 6 Cl on both sides." },
          ),
        ],
      },
      watch(
        "With an acid and a base, count water as H and OH",
        "HNO3 + Ba(OH)2 -> Ba(NO3)2 + H2O",
        [
          {
            s: 1,
            c: [1, 1, 1, 1],
            t: "The acid gives <b>H</b>. The base gives <b>OH</b>. Together they make {H2O}, so count {H2O} as 1 H and 1 OH.",
            d: [
              [
                { l: "", t: "[a.cat|{H}][x.j|{NO3 + Ba(}][b.new1.j|{OH}][z.j|{)_2}]" },
                { l: "Water", t: "[c.cat|{H}][d.new1|{OH}]" },
              ],
              "a>c b>d:green",
            ],
            say: "When an acid reacts with a base, they make water. The H comes from the acid, and the O H comes from the base. So here's a shortcut. Count each water as one H and one O H.",
          },
          {
            s: 3,
            c: [2, 1, 1, 1],
            on: [0],
            hi: "NO3",
            t: "Ba matches. {NO3} is 1 and 2, so write a 2 in front of {HNO3}.",
            say: "Barium matches already. Nitrate is one on the left, and two on the right. So you need two nitric acids.",
          },
          {
            s: 3,
            c: [2, 1, 1, 2],
            on: [3],
            hi: "OH",
            t: "Now there are 2 H and 2 OH, so they make <b>2</b> {H2O}.",
            say: "Save water for last. There are two H and two O H, so they make two waters.",
          },
          {
            s: 4,
            c: [2, 1, 1, 2],
            t: "Verify every piece. You could count single atoms instead: 4 H and 8 O on both sides.",
            say: "Verify. Every piece matches. If you count single atoms instead, you get four hydrogens and eight oxygens on both sides. Both ways work.",
          },
        ],
        ["NO3", "OH"],
      ),
      {
        skill: "water",
        in: "Now one with an acid and a base. Water goes last.",
        v: [
          guided(
            "Balance this acid and base",
            "H2SO4 + Al(OH)3 -> Al2(SO4)3 + H2O",
            [
              {
                k: [1],
                to: [1, 2, 1, 1],
                hi: "Al",
                sk: "unit",
                ask: "Start with Al. There are 2 on the right. How many {Al(OH)3}?",
                why: "Each {Al(OH)3} has 1 Al, so you need <b>2</b>.",
                bad: { 3: "The 3 goes with OH. Look at Al.", 1: "That's 1 Al, and there are 2 on the right." },
              },
              {
                k: [0],
                to: [3, 2, 1, 1],
                hi: "SO4",
                sk: "unit",
                ask: "There are 3 {SO4} on the right. How many {H2SO4}?",
                why: "Each {H2SO4} has 1 {SO4}, so you need <b>3</b>.",
                bad: { 1: "That's only 1 {SO4}. The 3 outside the parentheses means 3.", 12: "You counted O. Count {SO4} as one piece." },
              },
              {
                k: [3],
                to: [3, 2, 1, 6],
                hi: "OH",
                sk: "water",
                ask: "Look at H and OH in the table. How many {H2O} do they make?",
                why: "3 × 2 = 6 H, and 2 × 3 = 6 OH. Each {H2O} uses one of each, so that's <b>6</b>.",
                bad: {
                  3: "Each {H2SO4} brings 2 H, so 3 of them bring 6.",
                  12: "One H and one OH make one {H2O}. Don't add them.",
                  5: "Multiply: 2 × 3 = 6 OH.",
                },
              },
            ],
            { units: ["SO4", "OH"], yes: "Verify: 6 H, 3 {SO4}, 2 Al and 6 OH on both sides." },
          ),
          guided(
            "Balance this acid and base",
            "H3PO4 + Mg(OH)2 -> Mg3(PO4)2 + H2O",
            [
              {
                k: [1],
                to: [1, 3, 1, 1],
                hi: "Mg",
                sk: "unit",
                ask: "Start with Mg. There are 3 on the right. How many {Mg(OH)2}?",
                why: "Each {Mg(OH)2} has 1 Mg, so you need <b>3</b>.",
                bad: { 2: "The 2 goes with OH. Look at Mg." },
              },
              {
                k: [0],
                to: [2, 3, 1, 1],
                hi: "PO4",
                sk: "unit",
                ask: "There are 2 {PO4} on the right. How many {H3PO4}?",
                why: "Each {H3PO4} has 1 {PO4}, so you need <b>2</b>.",
                bad: { 8: "You counted O. Count {PO4} as one piece.", 1: "The 2 outside the parentheses means 2 {PO4}." },
              },
              {
                k: [3],
                to: [2, 3, 1, 6],
                hi: "OH",
                sk: "water",
                ask: "Look at H and OH in the table. How many {H2O} do they make?",
                why: "2 × 3 = 6 H, and 3 × 2 = 6 OH. Each {H2O} uses one of each, so that's <b>6</b>.",
                bad: { 12: "One H and one OH make one {H2O}. Don't add them.", 5: "Multiply: 2 × 3 = 6 H." },
              },
            ],
            { units: ["PO4", "OH"], yes: "Verify: 6 H, 2 {PO4}, 3 Mg and 6 OH on both sides." },
          ),
        ],
      },
    ],
  },
  {
    name: "Burning",
    jump: [
      {
        h: "Balance this equation",
        st: [
          solo(
            "Type every coefficient.",
            "C2H4O + O2 -> CO2 + H2O",
            [2, 5, 4, 4],
            "C: 2. H: 2. The right has 6 O, and the fuel brings 1, so {O2} brings 5. That's 5/2, so double everything.",
            { sk: "odd" },
          ),
        ],
      },
    ],
    items: [
      watch("Burning a fuel: C first, then H, then O", "C2H2 + O2 -> CO2 + H2O", [
        {
          s: 2,
          c: [1, 1, 1, 1],
          t: "Balance <b>C, then H, then O</b>. {O2} is an element by itself, so changing it can't mess up C or H. That's why it goes last.",
          say: "Burning is called combustion. A fuel reacts with oxygen, and makes carbon dioxide and water. Balance carbon first, then hydrogen, and oxygen last. O two is by itself, so when you change it, nothing else changes.",
        },
        {
          s: 3,
          c: [1, 1, 2, 1],
          on: [2],
          hi: "C",
          t: "2 C on the left, so {2CO2}. H already matches: 2 and 2.",
          say: "There are two carbons, so you need two carbon dioxides. Hydrogen already matches.",
        },
        {
          s: 3,
          c: [1, 1, 2, 1],
          hi: "O",
          t: "O on the right is 4 + 1 = <b>5</b>. But {O2} brings 2 at a time, and 5 is odd.",
          say: "Now oxygen. Four in the carbon dioxide, plus one in the water, is five. But oxygen comes in twos, and five is odd.",
        },
        {
          s: 3,
          c: [1, 2.5, 2, 1],
          on: [1],
          hi: "O",
          t: "Use a <b>fraction</b> for now: 5 ÷ 2 is 5/2, and 5/2 × 2 = 5 O.",
          d: [
            [
              { l: "", t: "[a.num1|5 {O} needed] ÷ [c.cat|2 in each {O2}]" },
              { l: "", t: '<span class="fr"><span>[b.num1|5]</span><span>[d.cat|2]</span></span> {O2}' },
            ],
            "a>b:gold",
          ],
          say: "So use a fraction, just for now. You need five oxygens, and each molecule has two. Five divided by two is five halves. Now oxygen matches.",
        },
        {
          s: 4,
          c: [2, 5, 4, 2],
          on: [0, 1, 2, 3],
          t: "You can't have half a molecule. The denominator is 2, so multiply <b>every</b> coefficient by 2.",
          d: [
            [
              { l: "", t: "[a.cat|1] &nbsp; [b.num1|5/2] &nbsp; [c.cat|2] &nbsp; [d.cat|1]" },
              { l: "× 2", t: "[e.cat|2] &nbsp; [f.num1|5] &nbsp; [g.cat|4] &nbsp; [h.cat|2]" },
            ],
            "a>e b>f:gold c>g d>h",
          ],
          say: "But coefficients have to be whole numbers. The bottom of the fraction is two, so multiply every coefficient by two. Not just the oxygen. All of them. Now it's two, five, four and two.",
        },
      ]),
      {
        h: "A common mistake: doubling only the {O2}",
        cap: "Multiply <b>every</b> coefficient, even the ones that are 1 and aren't written.",
        say: "Here's a common mistake. Dee doubled only the oxygen, to get rid of the fraction. But then there are ten oxygens on the left, and five on the right. Every coefficient has to double, even the ones you can't see.",
        fig: () =>
          wrongRight(
            "Dee",
            ["{C2H2} + 5/2 {O2 -> 2CO2 + H2O}", '<span class="bad">{C2H2 + 5O2 -> 2CO2 + H2O}</span>'],
            ["{C2H2} + 5/2 {O2 -> 2CO2 + H2O}", "<b>{2C2H2 + 5O2 -> 4CO2 + 2H2O}</b>"],
          ),
      },
      {
        skill: "odd",
        in: "Let's do one together. Carbon, then hydrogen, then oxygen.",
        v: [
          guided(
            "Burn {C3H6}",
            "C3H6 + O2 -> CO2 + H2O",
            [
              {
                k: [2, 3],
                to: [1, 1, 3, 3],
                hi: "C",
                sk: "bal",
                ask: "There are 3 C and 6 H on the left. How many {CO2} and {H2O}?",
                why: "3 C need <b>3</b> {CO2}. Each {H2O} has 2 H, so 6 H need <b>3</b> {H2O}.",
                bad: { 1: "Each {CO2} has 1 C, and there are 3 C on the left." },
                miss: (v) =>
                  v[1] === 6
                    ? "6 is how many H atoms there are. Each {H2O} has 2, so divide."
                    : v[0] === 1
                      ? "Each {CO2} has 1 C, and there are 3 C on the left."
                      : "",
              },
              {
                k: [1],
                to: [1, 4.5, 3, 3],
                hi: "O",
                sk: "odd",
                ask: "The right has 6 + 3 = 9 O, and {O2} brings 2 at a time. What goes on top of the fraction?",
                why: "9 ÷ 2 is <b>9/2</b>, so the 9 goes on top.",
                bad: { 4: "Don't round. Put the 9 on top: 9 ÷ 2 = 9/2.", 3: "You need 9 O atoms, not 3." },
              },
              {
                k: [0, 1, 2, 3],
                to: [2, 9, 6, 6],
                sk: "odd",
                ask: "Now multiply every coefficient by 2.",
                why: "1, 9/2, 3 and 3 become <b>2, 9, 6 and 6</b>.",
                hint: "Double all four numbers. {C3H6} has a 1 in front that isn't written.",
                bad: { 1: "{C3H6} has a 1 in front that isn't written. Double it too." },
                miss: (v) =>
                  v[0] === 1 ? "{C3H6} has a 1 in front that isn't written. Double it too." : v[1] === 18 ? "9/2 × 2 = 9." : "",
              },
            ],
            { yes: "Verify: 6 C, 12 H and 18 O on both sides." },
          ),
          guided(
            "Burn {C4H10}",
            "C4H10 + O2 -> CO2 + H2O",
            [
              {
                k: [2, 3],
                to: [1, 1, 4, 5],
                hi: "C",
                sk: "bal",
                ask: "There are 4 C and 10 H on the left. How many {CO2} and {H2O}?",
                why: "4 C need <b>4</b> {CO2}. Each {H2O} has 2 H, so 10 H need <b>5</b> {H2O}.",
                bad: { 1: "Each {CO2} has 1 C, and there are 4 C on the left." },
                miss: (v) => (v[1] === 10 ? "10 is how many H atoms there are. Each {H2O} has 2, so divide." : ""),
              },
              {
                k: [1],
                to: [1, 6.5, 4, 5],
                hi: "O",
                sk: "odd",
                ask: "The right has 8 + 5 = 13 O, and {O2} brings 2 at a time. What goes on top of the fraction?",
                why: "13 ÷ 2 is <b>13/2</b>, so the 13 goes on top.",
                bad: { 6: "Don't round. Put the 13 on top: 13 ÷ 2 = 13/2." },
              },
              {
                k: [0, 1, 2, 3],
                to: [2, 13, 8, 10],
                sk: "odd",
                ask: "Now multiply every coefficient by 2.",
                why: "1, 13/2, 4 and 5 become <b>2, 13, 8 and 10</b>.",
                hint: "Double all four numbers. {C4H10} has a 1 in front that isn't written.",
                bad: { 1: "{C4H10} has a 1 in front that isn't written. Double it too." },
              },
            ],
            { yes: "Verify: 8 C, 20 H and 26 O on both sides." },
          ),
        ],
      },
      watch("Some fuels bring their own oxygen", "CH3OH + O2 -> CO2 + H2O", [
        {
          s: 2,
          c: [1, 1, 1, 1],
          t: "{CH3OH} is an alcohol. It has 4 H in all, and <b>1 O</b>. C already matches.",
          say: "Some fuels, like alcohol, have oxygen in them. This one has four hydrogens, three here and one at the end. And it has one oxygen. Carbon matches already.",
        },
        { s: 3, c: [1, 1, 1, 2], on: [3], hi: "H", t: "4 H on the left, so {2H2O}.", say: "Four hydrogens need two waters." },
        {
          s: 3,
          c: [1, 1.5, 1, 2],
          on: [1],
          hi: "O",
          t: "The right has 2 + 2 = 4 O. The fuel brings 1, so {O2} only has to bring <b>3</b>. That's 3/2.",
          d: [
            [
              { l: "O you need", t: "4 − [a.cat|1 from the fuel] = [b.num1|3]" },
              { l: "", t: '<span class="fr"><span>[c.num1|3]</span><span>2</span></span> {O2}' },
            ],
            "b>c:gold",
          ],
          say: "The right side has four oxygens. The fuel already brings one of them. So the O two only has to bring three. Three divided by two is three halves.",
        },
        {
          s: 4,
          c: [2, 3, 2, 4],
          on: [0, 1, 2, 3],
          t: "Multiply every coefficient by 2. Verify: 2 C, 8 H and 8 O on both sides.",
          say: "Multiply every coefficient by two. Then verify. Two carbons, eight hydrogens and eight oxygens on both sides.",
        },
      ]),
    ],
  },
  {
    name: "Notes",
    notes: (f) =>
      `<h3>Balancing equations</h3><p>Law of Conservation of Matter: matter can't be ${f("created")} or ${f("destroyed")}. So both sides have the same number of each kind of ${f("atom")}.</p><p>Change ${f("coefficients")}. Never change ${f("subscripts")}, because that makes a different ${f("substance")}.</p><p><b>1. Count</b> the atoms. {2Ca(OH)2} has ${f("4")} H.</p><p><b>2. Choose</b> where to start: the element in the ${f("fewest")} substances. Leave ${f("H")} and ${f("O")} for last.</p><p><b>3. Change</b> one coefficient at a time. After each change, ${f("recheck")}.</p><p><b>4. Verify.</b> Use the ${f("smallest")} whole numbers.</p><p>A polyatomic ion on both sides counts as ${f("one piece")}. With an acid and a base, count water as ${f("H")} and ${f("OH")}.</p><p>Burning: balance ${f("C")}, then ${f("H")}, then ${f("O")}. If you need a fraction such as 5/2, multiply ${f("every")} coefficient by ${f("2")}.</p>`,
  },
  {
    name: "Your turn",
    items: [
      {
        skill: "bal",
        in: "Now you do all four steps. Type every coefficient. The table counts for you, so watch the red rows.",
        v: [
          {
            h: "Balance this equation",
            st: [
              solo(
                "Al is in 2 substances, and so is {SO4}. Start with either one.",
                "Al + H2SO4 -> Al2(SO4)3 + H2",
                [2, 3, 1, 3],
                "{Al2(SO4)3} has 2 Al and 3 {SO4}, so you need 2 Al and 3 {H2SO4}. That's 6 H, which makes 3 {H2}.",
                { units: ["SO4"], hint: "Match Al first. Then match {SO4}. H goes last." },
              ),
            ],
          },
          {
            h: "Balance this equation",
            st: [
              solo(
                "Type every coefficient.",
                "Zn + H3PO4 -> Zn3(PO4)2 + H2",
                [3, 2, 1, 3],
                "{Zn3(PO4)2} has 3 Zn and 2 {PO4}, so you need 3 Zn and 2 {H3PO4}. That's 6 H, which makes 3 {H2}.",
                { units: ["PO4"], hint: "Match Zn first. Then match {PO4}. H goes last." },
              ),
            ],
          },
        ],
      },
      {
        skill: "fuel",
        in: "This fuel has oxygen in it. This time there's no table, so count on paper. Remember to subtract the oxygen that the fuel brings.",
        ok: "That was a hard one, and you did it.",
        v: [
          {
            h: "Burn {C3H7OH}",
            st: [
              solo(
                "Work it out on paper: C, then H, then O.",
                "C3H7OH + O2 -> CO2 + H2O",
                [2, 9, 6, 8],
                "3 {CO2}. There are 8 H, so 4 {H2O}. The right has 6 + 4 = 10 O, and the fuel brings 1, so {O2} brings 9. That's 9/2, so double everything.",
                {
                  sk: "fuel",
                  tally: false,
                  hint: "It has 3 C and 7 + 1 = 8 H. After those, count O on the right, and subtract the 1 O in the fuel.",
                },
              ),
            ],
          },
          {
            h: "Burn {C4H9OH}",
            st: [
              solo(
                "Work it out on paper: C, then H, then O.",
                "C4H9OH + O2 -> CO2 + H2O",
                [1, 6, 4, 5],
                "4 {CO2}. There are 10 H, so 5 {H2O}. The right has 8 + 5 = 13 O, and the fuel brings 1, so {O2} brings 12. That's 6 {O2}, with no fraction.",
                {
                  sk: "fuel",
                  tally: false,
                  hint: "It has 4 C and 9 + 1 = 10 H. After those, count O on the right, and subtract the 1 O in the fuel.",
                },
              ),
            ],
          },
        ],
      },
    ],
  },
  {
    name: "Show it",
    extra: {
      say: "Here's a harder one. It isn't part of your score.",
      h: "Here O is in two products",
      eq: "NH3 + O2 -> NO + H2O",
      st: [
        solo(
          "Factories use this to make fertilizer. Work on paper: N, then H, then O.",
          "NH3 + O2 -> NO + H2O",
          [4, 5, 4, 6],
          "H is 3 and 2, so make 6: 2 {NH3} and 3 {H2O}. Then 2 {NO}. The right has 2 + 3 = 5 O, so 5/2 {O2}. Double everything.",
          { tally: false, hint: "H is 3 and 2, so make 6. That gives {2NH3} and {3H2O}. Then fix N, and count O." },
        ),
      ],
    },
  },
];
