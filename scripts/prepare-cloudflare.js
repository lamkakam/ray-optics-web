const { writeFile } = require("node:fs/promises");
const path = require("node:path");
const { prepareRelease } = require("./prepare-release");

const CLOUDFLARE_HEADERS = `/*
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  Permissions-Policy: tools=(self)
`;

async function prepareCloudflarePages(outDir, destinationDir) {
  await prepareRelease(outDir, destinationDir);
  await writeFile(path.join(destinationDir, "_headers"), CLOUDFLARE_HEADERS, "utf8");
}

if (require.main === module) {
  prepareCloudflarePages(
    path.resolve("out"),
    path.resolve("cloudflare-pages"),
  ).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { CLOUDFLARE_HEADERS, prepareCloudflarePages };
