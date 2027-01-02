"use client";

import { ExternalLink } from "@/shared/components/primitives/ExternalLink";
import { Header } from "@/shared/components/primitives/Header";
import { Paragraph } from "@/shared/components/primitives/Paragraph";
import { APP_VERSION } from "@/shared/lib/appVersion";

const LICENSE_TEXT = `BSD 3-Clause License

Copyright (c) 2026, Ka Kam Lam

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
`;

/**
 * AGPL packages that the browser bundle ships as bytecode, with the source archive of
 * exactly the shipped version. Keep them equal to `scripts/pyodide-bundle.config.json`.
 */
const AGPL_PACKAGES = [
  {
    name: "zmxtools",
    version: "0.1.5",
    sourceUrl:
      "https://files.pythonhosted.org/packages/9e/75/71ac464a533af4f378e24739690b561879626bd8b1a472f24dc28be945ca/zmxtools-0.1.5.tar.gz",
  },
] as const;

/**
 *
 * ## Behaviour
 * - Renders the About heading and explanatory text inline in the route file
 * - Displays `Version: <version>` directly below the heading using the shared version bundled from the root package JSON
 * - Describes Ray Optics Web as a browser-based optical design GUI
 * - Mentions the RayOptics library and Pyodide (Python to WebAssembly)
 * - Notes that all computation is local and no server-side processing occurs
 * - Renders the current root `LICENSE` contents verbatim in a whitespace-preserving `<pre><code>` block
 * - Includes a `Third-Party License` section with vertically grouped `ExternalLink`s:
 * - `View Third-Party Licenses` links to `https://redirect.github.com/lamkakam/ray-optics-web/blob/main/THIRD-PARTY-LICENSES.md`
 * - `View Python Third-Party Licenses` links to `https://redirect.github.com/lamkakam/ray-optics-web/blob/main/THIRD-PARTY-PYTHON-LICENSES.md`
 * - States that AGPL packages are distributed as compiled bytecode and links to the exact source archive of each one
 * - Keeps the About content vertically scrollable within the app shell
 */
export default function AboutPage() {
  return (
    <div className="p-6 overflow-y-auto">
      <Header level={2} className="mb-4">
        About
      </Header>
      <div className="space-y-4">
        <Paragraph>Version: {APP_VERSION}</Paragraph>
        <Paragraph>
          Ray Optics Web is a browser-based graphical interface for optical
          system design and analysis. It uses RayOptics, a Python library for
          geometrical and image-forming optics, running entirely in your browser
          via Pyodide (Python compiled to WebAssembly).
        </Paragraph>
        <Paragraph>
          No data is sent to any server - all computation happens locally in
          your browser.
        </Paragraph>
        <section>
          <Header level={3} className="mb-2">
            License
          </Header>
          <pre className="overflow-x-auto rounded bg-gray-100 p-4 text-sm dark:bg-gray-800">
            <code>{LICENSE_TEXT}</code>
          </pre>
        </section>
        <section>
          <Header level={3} className="mb-2">
            Third-Party License
          </Header>
          <div className="flex flex-col gap-2">
            <ExternalLink
              href="https://redirect.github.com/lamkakam/ray-optics-web/blob/main/THIRD-PARTY-LICENSES.md"
              aria-label="View List of Third-Party TypeScript and JavaScript Packages Licenses"
            >
              View List of Third-Party TypeScript and JavaScript Packages
              Licenses
            </ExternalLink>
            <ExternalLink
              href="https://redirect.github.com/lamkakam/ray-optics-web/blob/main/THIRD-PARTY-PYTHON-LICENSES.md"
              aria-label="View List of Third-Party Python Package Licenses"
            >
              View List of Third-Party Python Package Licenses
            </ExternalLink>
          </div>
          <Paragraph className="mt-4 mb-2">
            This application distributes the following package, licensed under
            the GNU Affero General Public License v3, as compiled Python
            bytecode. Its complete source code is available for download:
          </Paragraph>
          <div className="flex flex-col gap-2">
            {AGPL_PACKAGES.map(({ name, version, sourceUrl }) => (
              <ExternalLink
                key={name}
                href={sourceUrl}
                aria-label={`Download the source code of ${name} ${version}`}
              >
                Source code of {name} {version} (AGPL-3.0)
              </ExternalLink>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
