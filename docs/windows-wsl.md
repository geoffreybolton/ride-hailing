# Windows 11 + WSL2 Setup (Android + Expo Dev Client)

This doc is **optional**. You only need it if:

- Docker, the backend, and Expo dev servers run **inside WSL2** (Ubuntu), and
- Your **Android emulator or device** runs on **Windows**, and
- You want everything to talk via `localhost` using `portproxy` and `adb reverse`.

The idea:

> WSL2 (backend & Expo) -> Windows portproxy -> `localhost` on Windows -> `adb reverse` -> `localhost` on the emulator or device.

---

## Endpoints: `localhost` vs `10.0.2.2`

This guide assumes you are using `adb reverse` for the backend and Expo ports. With `adb reverse`, the Android emulator/device can use `localhost` for everything.

Make sure these stay set to `localhost` (not `10.0.2.2`):

- `mobility-mobile-apps/mobile-shared/config.ts`
  - `graphqlHttp: http://localhost:8080/graphql`
  - `graphqlWs: ws://localhost:8080/graphql`
  - `ingest: http://localhost:8081`
  - `shardRouter: http://localhost:8787`

- `mobility-platform/shard-router/shards.json`
  - POP `endpoints.graphqlHttp/graphqlWs/ingest` should also use `localhost`

If you are **not** using `adb reverse`, then:
- **Android emulator only:** use `10.0.2.2` instead of `localhost`
- **Physical device:** use your host machine's LAN IP instead of `localhost`

---

## 1. Start backend and Expo in WSL

In your WSL shell:

```bash
# Backend (Docker)
cd ~/projects/ride-hailing/mobility-platform
docker compose up -d

# Driver Expo dev server (example port 8082)
cd ~/projects/ride-hailing/mobility-mobile-apps/driver
npx expo start --dev-client --port 8082

# Rider Expo dev server (example port 8083)
cd ~/projects/ride-hailing/mobility-mobile-apps/rider
npx expo start --dev-client --port 8083
```

At this point, inside WSL you should see:

- API at `http://localhost:8080/graphql`
- Ingest at `http://localhost:8081/ingest/location`
- Shard router at `http://localhost:8787/assign`
- Expo dev servers at `http://localhost:8082` (driver) and `http://localhost:8083` (rider)

---

## 2. Forward ports from Windows to WSL (portproxy)

Open **Windows PowerShell as Administrator** and run:

```powershell
# Get the current WSL IP
$wslIp = (wsl.exe hostname -I).Trim().Split(' ')[0]

# Backend ports: 8080 (API), 8081 (Ingest), 8787 (Shard router)
foreach ($p in 8080,8081,8787) {
  netsh interface portproxy delete v4tov4 listenaddress=0.0.0.0 listenport=$p *> $null
  netsh interface portproxy delete v4tov4 listenaddress=127.0.0.1 listenport=$p *> $null

  netsh interface portproxy add v4tov4 `
    listenaddress=0.0.0.0 listenport=$p `
    connectaddress=$wslIp connectport=$p
}

# Expo dev servers: 8082 (driver), 8083 (rider)
foreach ($p in 8082,8083) {
  netsh interface portproxy delete v4tov4 listenaddress=127.0.0.1 listenport=$p *> $null

  netsh interface portproxy add v4tov4 `
    listenaddress=127.0.0.1 listenport=$p `
    connectaddress=$wslIp connectport=$p
}

# Ensure the service that backs portproxy is running
sc start iphlpsvc | Out-Null

# Optional: see current mappings
netsh interface portproxy show v4tov4
```

Now, from **Windows**, hitting `localhost:8080`, `8081`, `8787`, `8082`, or `8083` reaches your WSL services.

---

## 3. Use `adb reverse` so the emulator/device sees `localhost`

In the same (admin) PowerShell, with an emulator or device connected:

```powershell
adb reverse --remove-all

# Backend ports
adb reverse tcp:8080 tcp:8080
adb reverse tcp:8081 tcp:8081
adb reverse tcp:8787 tcp:8787

# Driver Expo dev server
adb reverse tcp:8082 tcp:8082

# Rider Expo dev server
adb reverse tcp:8083 tcp:8083

adb reverse --list
```

From the Android side, `http://localhost:<port>` will now resolve back through Windows -> WSL.

---

## 4. Launch the Expo dev clients

Assuming you've already installed **custom dev clients** built with EAS (one for driver, one for rider) and they use these schemes:

- `com.example.driver://expo-development-client/...`
- `com.example.rider://expo-development-client/...`

In WSL you can sanity check the bundlers:

```bash
# Driver bundler
curl http://localhost:8082/status

# Rider bundler
curl http://localhost:8083/status
```

Then, from WSL (or Windows, as long as `adb` is on your `PATH` and points to the same device):

```bash
# Launch driver dev client and point it at the WSL Expo server on port 8082
adb shell am start -a android.intent.action.VIEW   -d "com.example.driver://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8082"

# Launch rider dev client and point it at the WSL Expo server on port 8083
adb shell am start -a android.intent.action.VIEW   -d "com.example.rider://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8083"
```

Adjust the package/scheme (`com.example.driver`, `com.example.rider`) if you've renamed them.

---

## 5. Cleanup (optional)

To remove all the portproxy rules and reverse mappings:

```powershell
# PowerShell (Admin)
foreach ($p in 8080,8081,8787,8082,8083) {
  netsh interface portproxy delete v4tov4 listenaddress=0.0.0.0 listenport=$p *> $null
  netsh interface portproxy delete v4tov4 listenaddress=127.0.0.1 listenport=$p *> $null
}

adb reverse --remove-all
```

---

## Troubleshooting: Windows Firewall (optional)

Most setups work without touching the firewall. However, if you use `netsh interface portproxy` with
`listenaddress=0.0.0.0` and connections hang or time out, Windows Defender Firewall may be blocking
inbound traffic to the forwarded ports.

Run in **PowerShell as Administrator** (adjust ports as needed):

```powershell
# Ensure the portproxy service is running
sc start iphlpsvc | Out-Null

# Allow inbound traffic to the forwarded ports (use Private instead of Any if you can)
New-NetFirewallRule -DisplayName "PortProxy 8080" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8080 -Profile Private *> $null
New-NetFirewallRule -DisplayName "PortProxy 8081" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8081 -Profile Private *> $null
New-NetFirewallRule -DisplayName "PortProxy 8787" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8787 -Profile Private *> $null

# Verify
Get-NetFirewallRule | Where-Object DisplayName -in 'PortProxy 8080','PortProxy 8081','PortProxy 8787' |
  Format-Table DisplayName, Enabled, Profile
```

Cleanup (optional):

```powershell
Remove-NetFirewallRule -DisplayName 'PortProxy 8080','PortProxy 8081','PortProxy 8787'
```

Tips (Firewall):

- If you bind portproxy to `127.0.0.1` only, firewall rules are typically unnecessary.
- Prefer `-Profile Private` over `Any` unless you specifically need Public access.
- If you still can't connect after adding rules, double-check:
  - `netsh interface portproxy show v4tov4`
  - `adb reverse --list`

---

## Notes

- `adb` in WSL can be the Windows `adb.exe` (for example, via `/mnt/c/.../platform-tools/adb.exe`). Just make sure `adb` sees the same device as Android Studio on Windows.
- The exact ports (8082, 8083) can be changed. If you do, update:
  - Expo `--port` flags,
  - `netsh` rules, and
  - `adb reverse` and dev-client URLs.
- If something isn't connecting, check all three hops:
  1. Service running in WSL (`curl http://localhost:<port>` from WSL),
  2. Windows to WSL via portproxy,
  3. Device to Windows via `adb reverse`.
