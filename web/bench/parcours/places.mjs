// Where each journey plays and as whom. Every journey has its own account, cameras and corner of
// the map, so that they can all run at once: the readers (1 to 4, 13, 15) keep to cameras no writer
// touches, the writers add their cameras where there is none, and nobody reads a total that
// another journey moves.

const cam = (id, lat, lon) => ({ id, at: [lon, lat] });

/** p13: from Paris out to Hauts-de-Seine, a commune there, then off to the west, where the
 * extract still lets the map stay (src/bounds.ts). */
const STROLL = {
  from: { code: "75", name: "Paris" },
  out: { code: "92", name: "Hauts-de-Seine", at: [2.2377, 48.8977] },
  commune: { insee: "92026", at: [2.2377, 48.8977] },
  away: [2.195, 48.895],
};

/** The CI extract: every camera of it stands in Courbevoie. The readers have its west side. */
export const CI = {
  region: "ci",
  city: { insee: "92026", name: "Courbevoie", typed: "courbev" },
  dep: { code: "92", name: "Hauts-de-Seine" },
  // A link that shows the whole département, and the finger's way to it.
  wide: { zoom: 7.5, at: [2.29, 48.89] },
  accounts: (format) => {
    const own = (n) => `pa${String(n).padStart(2, "0")}${format[0]}`;
    return {
      p5: own(5),
      p6: own(6),
      p7: own(7),
      p8: own(8),
      p11: own(11),
      p12: own(12),
      p14: own(14),
      p16: own(16),
      p17: own(17),
      p18: own(18),
      p19: own(19),
      team: "rev",
      reviewer: "rvw",
    };
  },
  // p01: a street of the reader's city, a camera of it in view. The extract holds no more than
  // the city: a first visit at the bare address would see nothing, so a link brings her there.
  p1: { at: [2.2357, 48.896], link: "#13/48.8965/2.2500" },
  p3: {
    depAt: [2.2268, 48.895],
    street: { typed: "avenue léonard", name: "Avenue Léonard de Vinci" },
    camera: cam("n1933603486", 48.89597, 2.23638),
  },
  // p04: a view of the west cameras only (no writer's).
  p4: { at: [2.2357, 48.896], zoom: { ordi: 18, tel: 17 } },
  p5: { camera: cam("n9622344411", 48.89758, 2.24015) },
  p6: { camera: cam("n12035135119", 48.89795, 2.23387), points: 400 },
  // Where an add is allowed: the box of the extract's cameras and buildings, and a margin.
  p7: {
    first: [2.242, 48.9012],
    second: [2.2428, 48.9012],
  },
  p8: {
    // Not the last camera by id: the points p06 is given stand there (givePoints).
    yes: cam("n1879237466", 48.89643, 2.23997),
    no: cam("n1945941168", 48.89993, 2.23884),
  },
  p9: { spot: [2.236, 48.8937] },
  p11: { camera: cam("n1864927349", 48.89724, 2.23925) },
  p12: {
    change: cam("n13610509865", 48.90031, 2.24159),
    remove: cam("n1945922096", 48.89983, 2.24006),
    after: cam("n2001239239", 48.89709, 2.23874),
  },
  // p13: Paris, which the extract has not, is a frame made up beside Hauts-de-Seine.
  p13: { ...STROLL, from: { ...STROLL.from, box: [1.6, 48.6, 2.1, 49.05] } },
  p15: { at: [2.2457, 48.9012], first: { insee: "92026", name: "Courbevoie" } },
  // p14: a camera answered twice, and a spot with none for the one added twice.
  p14: { change: cam("n9622344410", 48.89776, 2.23997), spot: [2.2421, 48.9003] },
  p16: { change: cam("n2001231961", 48.89653, 2.23917) },
  p18: {
    first: [2.2416, 48.8993],
    second: [2.243, 48.8992],
  },
  p19: { spot: [2.2414, 48.9009], points: 400 },
  // Away from p17's, which land some 45 m from where they are asked for beside a wide panel.
  p20: {
    first: [2.2434, 48.8996],
    second: [2.2434, 48.9004],
  },
  p21: { camera: cam("n1877495266", 48.8955, 2.23656) },
  p17: {
    city: { insee: "92026", name: "Courbevoie" },
    spots: [
      [2.2424, 48.8995],
      [2.2432, 48.8998],
      [2.2428, 48.899],
    ],
  },
};

/** The test site on the whole of France (--site): Paris 9e, its readers to the west and its
 * writers to the east, two rural communes and Calais for the adds. Nothing empties that site's
 * database between the formats: each has its own cameras, spots and accounts. */
const WRITERS = {
  ordi: {
    accounts: ["ana", "cara", "eve", "gil", "tess", "joe"],
    p5: { camera: cam("n13845593905", 48.87473, 2.34127) },
    p6: { camera: cam("n2355694088", 48.8729, 2.34041), points: 400 },
    p7: { first: [3.1284, 46.116], second: [3.1292, 46.116], north: [1.858, 50.951] },
    p8: {
      yes: cam("n8998864551", 48.87585, 2.34201),
      no: cam("n8998627692", 48.87581, 2.34336),
    },
    p9: { spot: [3.5128, 46.259] },
    p11: { camera: cam("n12657486425", 48.87922, 2.34315) },
    p12: {
      change: cam("n8998254232", 48.87706, 2.34582),
      remove: cam("n9082302918", 48.87966, 2.34586),
      after: cam("n8998627694", 48.88194, 2.34667),
    },
    p14: { change: cam("n13932131994", 48.8749, 2.34443), spot: [3.1302, 46.1168] },
    p16: { change: cam("n8998627697", 48.87835, 2.34495) },
    p18: { first: [3.13, 46.1176], second: [3.1308, 46.1176] },
    p19: { spot: [3.1272, 46.1168], points: 400 },
    p20: { first: [3.5136, 46.2596], second: [3.5136, 46.2602] },
    p21: { camera: cam("n971285016", 48.87584, 2.34644) },
    p17: {
      spots: [
        [0.5962, 49.0893],
        [0.5974, 49.0895],
        [0.5986, 49.0897],
      ],
    },
  },
  tel: {
    accounts: ["bob", "dan", "fay", "hal", "ivo", "lea"],
    p5: { camera: cam("n13845560494", 48.8738, 2.34273) },
    p6: { camera: cam("n8998627689", 48.87303, 2.33944), points: 400 },
    p7: { first: [3.3529, 46.1389], second: [3.3537, 46.1389], north: [1.8592, 50.9516] },
    p8: {
      yes: cam("n8998834728", 48.87315, 2.34309),
      no: cam("n8998254237", 48.87302, 2.34516),
    },
    p9: { spot: [2.5766, 46.3538] },
    p11: { camera: cam("n8998254233", 48.87682, 2.3473) },
    p12: {
      change: cam("n13932217179", 48.88303, 2.34598),
      remove: cam("n8998862311", 48.87097, 2.34677),
      after: cam("n8998254236", 48.88236, 2.34962),
    },
    p14: { change: cam("n12657485431", 48.87649, 2.34418), spot: [3.3547, 46.1397] },
    p16: { change: cam("n8986014320", 48.87735, 2.34935) },
    p18: { first: [3.3545, 46.1405], second: [3.3553, 46.1405] },
    p19: { spot: [3.3517, 46.1397], points: 400 },
    p20: { first: [2.5774, 46.3544], second: [2.5774, 46.355] },
    p21: { camera: cam("n7262802116", 48.87932, 2.34266) },
    p17: {
      spots: [
        [0.5962, 49.0872],
        [0.5974, 49.087],
        [0.5986, 49.0868],
      ],
    },
  },
};

export function france(format) {
  const { accounts, ...writers } = WRITERS[format];
  const [p5, p6, p7, p8, p11, p12] = accounts;
  return {
    region: "france",
    // The breadcrumb, after « Paris », says the arrondissement alone.
    city: { insee: "75109", name: "Paris 9e", typed: "paris 9", crumb: "9e" },
    dep: { code: "75", name: "Paris" },
    // The département that is its own city is named once in the breadcrumb.
    oneName: "Paris",
    wide: { zoom: 5.5, at: [2.5, 46.8] },
    // (p14, p17, p18 and p19 read no total: they may share others'; p16 reads one no other moves,
    // p11's)
    accounts: () => ({
      ...{ p5, p6, p7, p8, p11, p12, p14: p8, p16: p11, p17: p8, p18: p8, p19: p6 },
      team: "rev",
      reviewer: "rvw",
    }),
    // The bare address: a first visit sees France.
    p1: { at: [2.33, 48.876], link: "" },
    p3: {
      depAt: [2.347, 48.857],
      street: { typed: "rue taitbout", name: "Rue Taitbout" },
      camera: cam("n12657468147", 48.87318, 2.335271),
    },
    p4: { at: [2.33, 48.876], zoom: { ordi: 17, tel: 16 } },
    p13: STROLL,
    // p15: among the streets of an arrondissement, away from its cameras.
    p15: { at: [2.335, 48.8765], first: { insee: "75109", name: "Paris 9e" } },
    ...writers,
    p17: { ...writers.p17, city: { insee: "27056", name: "Bernay" } },
  };
}
