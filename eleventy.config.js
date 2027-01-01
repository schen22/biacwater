import { build } from "esbuild";

export default function (eleventyConfig) {
  // Only assets are copied as-is; content lives in src/ as templates.
  eleventyConfig.addPassthroughCopy({ "src/assets": "assets" });

  // TypeScript app → one minified bundle (docs/system-design.md §1.1).
  eleventyConfig.on("eleventy.before", async ({ directories }) => {
    await build({
      entryPoints: ["src/app/app.ts"],
      bundle: true,
      minify: true,
      format: "esm",
      target: "es2022",
      outfile: `${directories.output}assets/js/app.js`,
      logLevel: "error",
    });
  });
  eleventyConfig.addWatchTarget("src/app/");
  // 11ty's watcher parses imported files as plain JS and stops at TypeScript syntax in src/app;
  // the watch target above already rebuilds on any change there.
  eleventyConfig.setWatchJavaScriptDependencies(false);

  return { dir: { input: "src", includes: "_includes", data: "_data", output: "_site" } };
}
