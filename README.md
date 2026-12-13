# FizhNet Sim

An interactive, client-side **L2 802.1Q VLAN, L3 Longest-Prefix Routing & Firewall ACL Packet Simulator** built with **TypeScript, React, Vite, and Tailwind CSS**.

Built as a standalone network engineering workbench to visualize how packets traverse switched VLANs, routers, and stateful/stateless firewall policies hop-by-hop—and to let learners design, break, and troubleshoot custom topologies right in the browser.

---

## Why I Built This

Studying networking and security concepts (CCNA & CompTIA Security+ foundations) often stops at reading diagrams or running static commands. **FizhNet Sim** turns those concepts into deterministic, unit-tested TypeScript code:

- Every hop resolves real **IPv4 CIDR subnets**, **802.1Q access/trunk VLAN tagging**, **ARP broadcast-domain reachability**, **Longest-Prefix Match routing**, **TTL decrements**, and **priority-ordered Firewall ACL evaluation**.
- Companion engineering project to my portfolio ([FizhTank](https://fizhtank.vercel.app/)) and Indonesian networking study notes ([FizhWiki](https://fizhwiki.vercel.app/)).

---

## Key Features

### 1. Deterministic Network Simulation Engine (`src/engine/`)
- **IPv4 & CIDR Math (`ip.ts`)**: Strict IPv4 validation, CIDR network/mask/broadcast/usable-host computation (including `/0` and `/30`), and **Longest-Prefix Match** route lookup.
- **L2 Switching & 802.1Q VLANs (`simulator.ts`)**: Models access ports (ingress VLAN tagging, egress untagging), trunk ports (`allowedVlans` enforcement), multi-switch BFS forwarding, and Router-on-a-Stick (`vlanSubinterfaces`).
- **L3 Routing & Firewall ACLs**: Directly connected subnets, static routes, host default gateways, TTL expiration & loop detection, ordered `ALLOW`/`DENY` ACL rules (`protocol`, `srcCidr`, `dstCidr`, `dstPort`), configurable default policy, and destination `listeningPorts` verification (`DELIVERED` vs `REFUSED` vs `DROPPED` vs `UNREACHABLE`).

### 2. Full-Viewport Engineering Workbench UI
- **Auto-Fit Pan & Zoom Topology Canvas (`TopologyCanvas.tsx`)**: Automatically fits any topology cleanly inside the viewport via `ResizeObserver` (`Fit` / `Ctrl+0`), with smooth mouse pan, cursor-centered scroll zoom, and draggable nodes.
- **Custom Scenario Builder (`builder.ts`)**:
  - Start from an empty canvas (**New Lab**) or fork any scenario (**Save Copy**), automatically persisted in `localStorage`.
  - Spawn **Host**, **L2 Switch**, **L3 Router**, and **Firewall** nodes on the canvas.
  - Wire cables via **Connect** mode with automatic port allocation (access vs. trunk), or click any cable to disconnect.
- **Wireshark-Style Packet Trace Drawer (`PacketTraceDrawer.tsx`)**: Collapsible bottom inspection table showing step-by-step packet events (`ORIGINATE`, `ROUTE_LOOKUP`, `TAG_VLAN`, `UNTAG_VLAN`, `ARP`, `ACL_PERMIT`, `ACL_DENY`, `DELIVER`, `DROP`) with interactive hop stepping (`←` / `→`).
- **Live Node Inspector & CIDR Lab (`NodeInspector.tsx`, `CidrCalculator.tsx`)**:
  - Rename nodes, edit host IP/CIDR and default gateway, add/remove host listening services, switch switchport modes (`access` / `trunk`), manage Router/Firewall 802.1Q subinterfaces and static routes, and add/toggle/delete firewall ACL rules in real time.
  - Built-in **IPv4 CIDR Analyzer** tab for quick subnet verification.
- **Command Palette (`Ctrl+K`) & Export/Import JSON**: Quickly switch labs, run test scenarios, jump to any node inspector, or export/import topologies as `.json`.

---

## Built-in Lab Scenarios (`src/engine/presets.ts`)

1. **Lab 1 — Multi-VLAN Homelab & Firewall**
   IT (`VLAN 10`), HR (`VLAN 20`), and Finance (`VLAN 30`) segmented across an 802.1Q trunk to an Arch Linux Firewall enforcing zero-trust ACLs (IT HTTPS allowed, HR isolated, plaintext HTTP blocked by default policy).
2. **Lab 2 — DMZ Perimeter & Internal DB**
   Multi-hop topology separating WAN clients, a perimeter Edge Firewall, a DMZ Web Server (`TCP/443`), an Internal Router, and a protected PostgreSQL database (`TCP/5432`).
3. **Lab 3 — Debug Lab: Trunk VLAN Pruned**
   Interactive troubleshooting exercise where `VLAN 30` is intentionally omitted from the switch trunk `gi0/1`. Inspect the L2 trace failure and add `30` to `Allowed VLANs` in the Node Inspector to restore connectivity.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Testing & Quality:** Vitest, oxlint, TypeScript (`tsc -b`)

---

## Getting Started

```bash
# 1. Clone repository
git clone https://github.com/Fizhkan/Fizhnet.git
cd Fizhnet

# 2. Install dependencies
npm install

# 3. Run unit tests (simulation engine & topology builder)
npm test

# 4. Run linter & production build check
npm run lint
npm run build

# 5. Start local development server
npm run dev
```

---

## Project Structure

```text
src/
├── engine/
│   ├── ip.ts                        # IPv4 parsing, CIDR math, longest-prefix match
│   ├── types.ts                     # Topology, interface, route, ACL, and trace types
│   ├── simulator.ts                 # Step-by-step L2/L3/ACL packet forwarding engine
│   ├── builder.ts                   # Custom node spawning, smart port linking, deletion
│   ├── presets.ts                   # Built-in lab scenarios (Multi-VLAN, DMZ, Debug Lab)
│   └── __tests__/
│       ├── simulator.test.ts        # 10 simulation engine unit tests
│       └── builder.test.ts          # 2 custom topology builder unit tests
├── components/
│   ├── TopologyCanvas.tsx           # Auto-fit pan/zoom canvas & builder toolbar
│   ├── PacketTraceDrawer.tsx        # Collapsible Wireshark-style hop trace table
│   ├── NodeInspector.tsx            # Live interface, VLAN, route & ACL rule editor
│   ├── CidrCalculator.tsx           # Embedded IPv4 CIDR subnet analyzer
│   └── CommandPalette.tsx           # Ctrl+K keyboard command menu
└── App.tsx                          # Full-viewport workbench & localStorage persistence
```

---

## Roadmap Ideas

- NAT / PAT translation & DHCP lease simulation
- STP (Spanning Tree) loop-prevention visualization on redundant L2 switch topologies
- Exportable CLI configuration snippets (Cisco IOS / Linux `nftables` & `iproute2`)

---

**Author:** Hafidz Sirajuddin ([@Fizhkan](https://github.com/Fizhkan))
