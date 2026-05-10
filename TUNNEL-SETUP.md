# Cloudflare Tunnel Setup

After `./deploy.sh` completes, add a route so the app is reachable from the internet.

## Add Route

1. Go to [Cloudflare Zero Trust](https://one.dash.cloudflare.com/) > **Networks** > **Tunnels**
2. Select your tunnel (the one serving `sketchpad.kempenich.ai`)
3. Go to **Public Hostname** tab > **Add a public hostname**
4. Configure:
   - **Subdomain**: `gprmax`
   - **Domain**: `kempenich.dev`
   - **Service Type**: HTTP
   - **URL**: `gprmax.gprmax.svc.cluster.local:80`
5. Save

The app is now live at `https://gprmax.kempenich.dev`

## Remove Route (cleanup)

1. Same tunnel > **Public Hostname** tab
2. Delete the `gprmax.kempenich.dev` entry
3. Run `./cleanup.sh` to delete the K8s namespace
