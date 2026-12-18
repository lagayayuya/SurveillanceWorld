// A commune's (or a municipal arrondissement's) or a département's properties in the admin
// tiles (pipeline/lacarte/tiles.py): what cameragap.ts reads of the commune under a camera. The
// panels themselves are Surveillance Go's (go/commune/).
export type AreaProps = Record<string, string | number | undefined>;
