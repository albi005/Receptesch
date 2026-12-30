{
  description = "Receptesch — Bun + TanStack Start + Drizzle recipe book";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
  };

  outputs =
    { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
      lib = pkgs.lib;
      bun = pkgs.bun;

      nodeModules = pkgs.stdenvNoCC.mkDerivation {
        pname = "receptesch-node-modules";
        version = "0.2.0";
        dontUnpack = true;
        dontFixup = true;

        nativeBuildInputs = [
          bun
          pkgs.cacert
        ];

        outputHashAlgo = "sha256";
        outputHashMode = "recursive";
        outputHash = "sha256-iX4uIKWJhuIaQO82UdGoTKMuZ1mFRlAlJzbs0kBoSAw=";

        buildPhase = ''
          export HOME="$TMPDIR"
          export BUN_INSTALL_CACHE_DIR="$TMPDIR/bun-cache"
          export SSL_CERT_FILE="${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt"
          cp -L ${./package.json} package.json
          cp -L ${./bun.lock} bun.lock
          chmod u+w package.json bun.lock
          bun install --frozen-lockfile --ignore-scripts --no-progress --backend=copyfile
        '';

        installPhase = ''
          mkdir -p "$out/node_modules"
          cp -R node_modules/. "$out/node_modules/"
        '';
      };

      receptesch = pkgs.stdenvNoCC.mkDerivation {
        pname = "receptesch";
        version = "0.2.0-${self.shortRev or "dirty"}";

        src = lib.cleanSourceWith {
          src = ./.;
          filter =
            path: _type:
            let
              base = baseNameOf (toString path);
            in
            base != "node_modules"
            && base != ".output"
            && base != ".nitro"
            && base != ".tanstack"
            && base != "dist"
            && base != "data"
            && base != ".env"
            && base != ".env.local"
            && base != "result"
            && base != "routeTree.gen.ts";
        };

        nativeBuildInputs = [ bun ];

        buildPhase = ''
          export HOME="$TMPDIR"
          mkdir -p node_modules
          for entry in ${nodeModules}/node_modules/*; do
            ln -s "$entry" "node_modules/$(basename "$entry")"
          done
          bun --bun ./node_modules/vite/bin/vite.js build
        '';

        installPhase = ''
          app="$out/share/receptesch"
          mkdir -p "$app" "$out/bin"

          cp -R .output drizzle config package.json tsconfig.json "$app/"
          mkdir -p "$app/src"
          cp -R src/db "$app/src/db"
          ln -s ${nodeModules}/node_modules "$app/node_modules"

          cat > "$out/bin/receptesch" <<EOF
          #!${pkgs.bash}/bin/bash
          set -euo pipefail
          export NODE_ENV="''${NODE_ENV:-production}"
          export RECEPTESCH_ADMINS_FILE="''${RECEPTESCH_ADMINS_FILE:-$app/config/admins.properties}"
          export RECEPTESCH_MIGRATIONS_DIR="''${RECEPTESCH_MIGRATIONS_DIR:-$app/drizzle}"
          exec ${bun}/bin/bun run "$app/.output/server/index.mjs" "\$@"
          EOF
          chmod +x "$out/bin/receptesch"

          cat > "$out/bin/receptesch-migrate" <<EOF
          #!${pkgs.bash}/bin/bash
          set -euo pipefail
          export RECEPTESCH_MIGRATIONS_DIR="''${RECEPTESCH_MIGRATIONS_DIR:-$app/drizzle}"
          exec ${bun}/bin/bun --tsconfig-override "$app/tsconfig.json" "$app/src/db/migrate.ts" --seed "\$@"
          EOF
          chmod +x "$out/bin/receptesch-migrate"
        '';

        meta.mainProgram = "receptesch";
      };
    in
    {
      packages.${system} = {
        default = receptesch;
        inherit receptesch nodeModules;
      };

      devShells.${system}.default = pkgs.mkShell {
        packages = [
          bun
          pkgs.postgresql_17
        ];
      };
    };
}
