// Writes /data/tide/<day>.json, one per Pacific day (docs/system-design.md §3.5).
export const data = {
  pagination: { data: "tides", size: 1, alias: "file" },
  permalink: ({ file }) => `/data/tide/${file.day}.json`,
  eleventyExcludeFromCollections: true,
};

export default ({ file }) => JSON.stringify(file);
