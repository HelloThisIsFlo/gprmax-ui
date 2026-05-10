# Cloudflare Tunnel Setup

The app is exposed via an existing Cloudflare Tunnel at `https://gprmax.kempenich.ai`.

## Current Route Configuration

- **Tunnel**: the one also serving `sketchpad.kempenich.ai`
- **Location**: [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) > **Networks** > **Tunnels** > tunnel > **Public Hostname**
- **Subdomain**: `gprmax`
- **Domain**: `kempenich.ai`
- **Service Type**: HTTP
- **URL**: `gprmax.gprmax.svc.cluster.local:80`

## Cleanup

1. Remove the `gprmax.kempenich.ai` entry from the tunnel's Public Hostname tab
2. Run `./cleanup.sh` to delete the K8s namespace
