{
  description = "d7tun6 site dev shell (bun)";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in
    {
      devShells = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          default = pkgs.mkShell {
            packages = with pkgs; [
              bun
              git
              jq
              curl
              cacert
              openssl
              pkg-config
              ffmpeg
              swaks
              woff2
              redis
              rclone
              stdenv.cc.cc.lib
            ];

            shellHook = ''
              export LD_LIBRARY_PATH=${pkgs.stdenv.cc.cc.lib}/lib:''${LD_LIBRARY_PATH:+$LD_LIBRARY_PATH}
              echo "d7tun6 site dev shell (bun)"
              echo ""
              echo "── dev ──"
              echo "  bun install            install deps"
              echo "  bun run dev            vite + api (localhost:5173)"
              echo "  bun run build          full production build"
              echo "  bun run test           run test suite"
              echo "  bun run typecheck      typescript checks"
              echo ""
              echo "── background ──"
              echo "  cd worker && bun install && bun run start   background worker (ffmpeg)"
              echo "  cd packages/admin && bun run dev            admin panel (port 5174)"
              echo ""
              echo "── redis ──"
              echo "  redis-cli ping         check local redis"
              echo ""
              echo "── deploy ──"
              echo "  docker build -t d7tun6/site .   single production image (see README.md)"
            '';
          };
        }
      );
    };
}
