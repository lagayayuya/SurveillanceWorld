// Where each journey plays and as whom. Every journey has its own account, cameras and corner of
// the map, so that they can all run at once: the readers (1 to 4) keep to cameras no writer
// touches, the writers add their cameras where there is none, and nobody reads a total that
// another journey moves.

const cam = (id, lat, lon) => ({ id, at: [lon, lat] });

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
};
