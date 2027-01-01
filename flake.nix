{
  description = "Nebbie Client: client MUD per Nebbie Arcane (Tauri 2 + Svelte 5), pacchetto e ambiente di sviluppo per NixOS";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      cargoToml = builtins.fromTOML (builtins.readFile ./src-tauri/Cargo.toml);
      libs = with pkgs; [
        webkitgtk_4_1 gtk3 libsoup_3 glib cairo pango gdk-pixbuf atk
        openssl librsvg dbus
      ];
    in {
      packages.${system}.default = pkgs.rustPlatform.buildRustPackage (finalAttrs: {
        pname = "nebbie-client";
        version = cargoToml.package.version;
        src = pkgs.lib.cleanSource ./.;

        cargoRoot = "src-tauri";
        buildAndTestSubdir = "src-tauri";
        cargoLock.lockFile = ./src-tauri/Cargo.lock;

        npmDeps = pkgs.fetchNpmDeps {
          inherit (finalAttrs) src;
          hash = "sha256-wQoy/kBav6jM6a67uq6zMRAmzDxzdTZeI6diO6ryynk=";
        };

        nativeBuildInputs = with pkgs; [
          cargo-tauri.hook nodejs npmHooks.npmConfigHook pkg-config wrapGAppsHook3
        ];
        buildInputs = libs ++ [ pkgs.glib-networking ];

        # La suite di test richiede un ambiente grafico e il server finto.
        doCheck = false;

        meta = {
          description = "Client MUD desktop per Nebbie Arcane";
          license = pkgs.lib.licenses.mit;
          mainProgram = "nebbie-client";
          platforms = [ system ];
        };
      });

      devShells.${system}.default = pkgs.mkShell {
        nativeBuildInputs = with pkgs; [
          pkg-config rustc cargo clippy rustfmt nodejs cargo-tauri
          gobject-introspection wrapGAppsHook3
        ];
        buildInputs = libs ++ [ pkgs.glib-networking ];
        shellHook = ''
          export XDG_DATA_DIRS="$GSETTINGS_SCHEMAS_PATH:$XDG_DATA_DIRS"
          # Evita finestra bianca con alcune GPU/driver.
          export WEBKIT_DISABLE_DMABUF_RENDERER=1
        '';
      };
    };
}
