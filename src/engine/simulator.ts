import {
  isIpInCidr,
  longestPrefixMatch,
  parseCidr,
  parseIpv4,
  type RoutableCandidate,
} from './ip';
import type {
  DeviceNode,
  NetworkInterface,
  NetworkLink,
  NetworkTopology,
  PacketSpec,
  SimulationResult,
  TraceHop,
} from './types';

interface L3Binding {
  iface: NetworkInterface;
  ipCidr: string;
  ip: string;
  vlanId?: number;
}

interface SwitchHopStep {
  switchDevice: DeviceNode;
  inLinkId: string;
  inIf: NetworkInterface;
  outLinkId: string;
  outIf: NetworkInterface;
  internalVlan: number;
  taggedIngress: boolean;
  strippedEgress: boolean;
}

interface L2SearchSuccess {
  ok: true;
  targetDevice: DeviceNode;
  targetIf: NetworkInterface;
  switchSteps: SwitchHopStep[];
  finalLinkId: string;
  receivedVlan?: number;
}

interface L2SearchFailure {
  ok: false;
  reason: string;
  failedAtDevice?: DeviceNode;
  linkId?: string;
}

function getDeviceL3Bindings(device: DeviceNode): L3Binding[] {
  const bindings: L3Binding[] = [];
  for (const iface of device.interfaces) {
    if (iface.ipCidr) {
      const parsed = parseCidr(iface.ipCidr);
      if (parsed) {
        bindings.push({ iface, ipCidr: iface.ipCidr, ip: parsed.ip });
      }
    }
    if (iface.vlanSubinterfaces) {
      for (const sub of iface.vlanSubinterfaces) {
        const parsed = parseCidr(sub.ipCidr);
        if (parsed) {
          bindings.push({
            iface,
            ipCidr: sub.ipCidr,
            ip: parsed.ip,
            vlanId: sub.vlanId,
          });
        }
      }
    }
  }
  return bindings;
}

function findConnectedPeer(
  topology: NetworkTopology,
  deviceId: string,
  interfaceId: string,
): { link: NetworkLink; peerDevice: DeviceNode; peerIf: NetworkInterface } | null {
  for (const link of topology.links) {
    let peerDeviceId: string | null = null;
    let peerIfId: string | null = null;

    if (link.aDeviceId === deviceId && link.aInterfaceId === interfaceId) {
      peerDeviceId = link.bDeviceId;
      peerIfId = link.bInterfaceId;
    } else if (link.bDeviceId === deviceId && link.bInterfaceId === interfaceId) {
      peerDeviceId = link.aDeviceId;
      peerIfId = link.aInterfaceId;
    }

    if (peerDeviceId && peerIfId) {
      const peerDevice = topology.devices.find((d) => d.id === peerDeviceId);
      const peerIf = peerDevice?.interfaces.find((i) => i.id === peerIfId);
      if (peerDevice && peerIf) {
        return { link, peerDevice, peerIf };
      }
    }
  }
  return null;
}

function interfaceOwnsIp(
  iface: NetworkInterface,
  ip: string,
  vlanId?: number,
): boolean {
  if (vlanId === undefined) {
    if (!iface.ipCidr) return false;
    const parsed = parseCidr(iface.ipCidr);
    return parsed?.ip === ip;
  }
  if (!iface.vlanSubinterfaces) return false;
  return iface.vlanSubinterfaces.some((sub) => {
    if (sub.vlanId !== vlanId) return false;
    const parsed = parseCidr(sub.ipCidr);
    return parsed?.ip === ip;
  });
}

function findL2DeliveryPath(
  topology: NetworkTopology,
  senderDevice: DeviceNode,
  outIf: NetworkInterface,
  initialVlan: number | undefined,
  targetIp: string,
): L2SearchSuccess | L2SearchFailure {
  const firstHop = findConnectedPeer(topology, senderDevice.id, outIf.id);
  if (!firstHop) {
    return {
      ok: false,
      reason: `Interface ${senderDevice.name}:${outIf.name} has no active cable link.`,
      failedAtDevice: senderDevice,
    };
  }

  // Direct L3-to-L3 or Host-to-Router link (no switch in between)
  if (firstHop.peerDevice.type !== 'l2-switch') {
    if (interfaceOwnsIp(firstHop.peerIf, targetIp, initialVlan)) {
      return {
        ok: true,
        targetDevice: firstHop.peerDevice,
        targetIf: firstHop.peerIf,
        switchSteps: [],
        finalLinkId: firstHop.link.id,
        receivedVlan: initialVlan,
      };
    }
    return {
      ok: false,
      reason: `ARP failed on ${firstHop.link.id}: ${firstHop.peerDevice.name} (${firstHop.peerIf.name}) does not own ${targetIp}${initialVlan ? ` on VLAN ${initialVlan}` : ''}.`,
      failedAtDevice: firstHop.peerDevice,
      linkId: firstHop.link.id,
    };
  }

  interface BfsState {
    sw: DeviceNode;
    inIf: NetworkInterface;
    inLinkId: string;
    internalVlan: number;
    taggedIngress: boolean;
    steps: SwitchHopStep[];
  }

  const validateSwitchIngress = (
    sw: DeviceNode,
    inIf: NetworkInterface,
    incomingVlan: number | undefined,
  ): { ok: true; internalVlan: number; taggedIngress: boolean } | { ok: false; reason: string } => {
    const mode = inIf.vlanMode ?? 'access';
    if (mode === 'access') {
      const accessVlan = inIf.accessVlan ?? 1;
      if (incomingVlan !== undefined && incomingVlan !== accessVlan) {
        return {
          ok: false,
          reason: `${sw.name}:${inIf.name} is an access port for VLAN ${accessVlan}, rejected tagged frame VLAN ${incomingVlan}.`,
        };
      }
      return { ok: true, internalVlan: accessVlan, taggedIngress: incomingVlan === undefined };
    }

    // Trunk port
    if (incomingVlan === undefined) {
      return {
        ok: false,
        reason: `${sw.name}:${inIf.name} is an 802.1Q trunk port and rejected untagged traffic.`,
      };
    }
    const allowed = inIf.allowedVlans ?? [];
    if (!allowed.includes(incomingVlan)) {
      return {
        ok: false,
        reason: `${sw.name}:${inIf.name} trunk blocked VLAN ${incomingVlan} (allowed: [${allowed.join(', ') || 'none'}]).`,
      };
    }
    return { ok: true, internalVlan: incomingVlan, taggedIngress: false };
  };

  const firstIngress = validateSwitchIngress(
    firstHop.peerDevice,
    firstHop.peerIf,
    initialVlan,
  );
  if (!firstIngress.ok) {
    return {
      ok: false,
      reason: firstIngress.reason,
      failedAtDevice: firstHop.peerDevice,
      linkId: firstHop.link.id,
    };
  }

  const queue: BfsState[] = [
    {
      sw: firstHop.peerDevice,
      inIf: firstHop.peerIf,
      inLinkId: firstHop.link.id,
      internalVlan: firstIngress.internalVlan,
      taggedIngress: firstIngress.taggedIngress,
      steps: [],
    },
  ];
  const visited = new Set<string>([
    `${firstHop.peerDevice.id}:${firstIngress.internalVlan}`,
  ]);
  const diagnostics: string[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const outSwitchIf of current.sw.interfaces) {
      if (outSwitchIf.id === current.inIf.id) continue;

      const mode = outSwitchIf.vlanMode ?? 'access';
      let egressVlan: number | undefined;
      let strippedEgress = false;

      if (mode === 'access') {
        const accessVlan = outSwitchIf.accessVlan ?? 1;
        if (accessVlan !== current.internalVlan) continue;
        egressVlan = undefined;
        strippedEgress = true;
      } else {
        const allowed = outSwitchIf.allowedVlans ?? [];
        if (!allowed.includes(current.internalVlan)) {
          diagnostics.push(
            `${current.sw.name}:${outSwitchIf.name} trunk skipped (VLAN ${current.internalVlan} not in allowed [${allowed.join(', ')}]).`,
          );
          continue;
        }
        egressVlan = current.internalVlan;
        strippedEgress = false;
      }

      const peer = findConnectedPeer(topology, current.sw.id, outSwitchIf.id);
      if (!peer) continue;

      const step: SwitchHopStep = {
        switchDevice: current.sw,
        inLinkId: current.inLinkId,
        inIf: current.inIf,
        outLinkId: peer.link.id,
        outIf: outSwitchIf,
        internalVlan: current.internalVlan,
        taggedIngress: current.taggedIngress,
        strippedEgress,
      };

      if (peer.peerDevice.type === 'l2-switch') {
        const nextIngress = validateSwitchIngress(
          peer.peerDevice,
          peer.peerIf,
          egressVlan,
        );
        if (!nextIngress.ok) {
          diagnostics.push(nextIngress.reason);
          continue;
        }
        const visitKey = `${peer.peerDevice.id}:${nextIngress.internalVlan}`;
        if (visited.has(visitKey)) continue;
        visited.add(visitKey);
        queue.push({
          sw: peer.peerDevice,
          inIf: peer.peerIf,
          inLinkId: peer.link.id,
          internalVlan: nextIngress.internalVlan,
          taggedIngress: nextIngress.taggedIngress,
          steps: [...current.steps, step],
        });
      } else if (interfaceOwnsIp(peer.peerIf, targetIp, egressVlan)) {
        return {
          ok: true,
          targetDevice: peer.peerDevice,
          targetIf: peer.peerIf,
          switchSteps: [...current.steps, step],
          finalLinkId: peer.link.id,
          receivedVlan: egressVlan,
        };
      }
    }
  }

  return {
    ok: false,
    reason:
      diagnostics[0] ??
      `ARP failed: no host owning ${targetIp} is reachable inside VLAN ${firstIngress.internalVlan}.`,
    failedAtDevice: firstHop.peerDevice,
    linkId: firstHop.link.id,
  };
}

function resolveEgressVlan(iface: NetworkInterface, targetIp: string): number | undefined {
  if (iface.ipCidr && isIpInCidr(targetIp, iface.ipCidr)) {
    return undefined;
  }
  if (iface.vlanSubinterfaces) {
    for (const sub of iface.vlanSubinterfaces) {
      if (isIpInCidr(targetIp, sub.ipCidr)) {
        return sub.vlanId;
      }
    }
  }
  return undefined;
}

/** Simulate a packet traversing the network topology step-by-step. */
export function simulatePacket(
  topology: NetworkTopology,
  packet: PacketSpec,
): SimulationResult {
  const hops: TraceHop[] = [];
  const visitedLinkIds = new Set<string>();
  let stepCounter = 1;
  let ttl = packet.ttl ?? 64;

  const pushHop = (hop: Omit<TraceHop, 'step'>) => {
    hops.push({ step: stepCounter++, ...hop });
    if (hop.linkId) visitedLinkIds.add(hop.linkId);
  };

  if (parseIpv4(packet.dstIp) === null) {
    return {
      status: 'UNREACHABLE',
      summary: `Invalid destination IPv4 address: "${packet.dstIp}".`,
      dstIp: packet.dstIp,
      protocol: packet.protocol,
      dstPort: packet.dstPort,
      hops,
      visitedLinkIds: [],
    };
  }

  const srcDevice = topology.devices.find((d) => d.id === packet.srcDeviceId);
  if (!srcDevice) {
    return {
      status: 'UNREACHABLE',
      summary: `Source device "${packet.srcDeviceId}" not found.`,
      dstIp: packet.dstIp,
      protocol: packet.protocol,
      dstPort: packet.dstPort,
      hops,
      visitedLinkIds: [],
    };
  }

  const srcBindings = getDeviceL3Bindings(srcDevice);
  if (srcBindings.length === 0) {
    return {
      status: 'UNREACHABLE',
      summary: `${srcDevice.name} has no IPv4 interface configured.`,
      dstIp: packet.dstIp,
      protocol: packet.protocol,
      dstPort: packet.dstPort,
      hops,
      visitedLinkIds: [],
    };
  }

  const srcIp = srcBindings[0].ip;
  const protoLabel =
    packet.protocol === 'ICMP'
      ? 'ICMP Echo'
      : `${packet.protocol}/${packet.dstPort ?? '?'}`;

  pushHop({
    deviceId: srcDevice.id,
    deviceName: srcDevice.name,
    deviceType: srcDevice.type,
    layer: 'HOST',
    action: 'ORIGINATE',
    ttl,
    detail: `Originating ${protoLabel} packet from ${srcIp} → ${packet.dstIp}.`,
  });

  // Check self-delivery
  if (srcBindings.some((b) => b.ip === packet.dstIp)) {
    pushHop({
      deviceId: srcDevice.id,
      deviceName: srcDevice.name,
      deviceType: srcDevice.type,
      layer: 'HOST',
      action: 'DELIVER',
      ttl,
      detail: `Destination ${packet.dstIp} is local to ${srcDevice.name}.`,
    });
    return {
      status: 'DELIVERED',
      summary: `Delivered locally on ${srcDevice.name}.`,
      srcIp,
      dstIp: packet.dstIp,
      protocol: packet.protocol,
      dstPort: packet.dstPort,
      hops,
      visitedLinkIds: [...visitedLinkIds],
      finalDeviceId: srcDevice.id,
    };
  }

  interface RoutingDecision {
    outIf: NetworkInterface;
    nextHopIp: string;
    egressVlan?: number;
    note: string;
  }

  const pickRoutingDecision = (device: DeviceNode): RoutingDecision | { error: string } => {
    const bindings = getDeviceL3Bindings(device);
    const candidates: RoutableCandidate<{
      outIf: NetworkInterface;
      nextHopIp?: string;
      vlanId?: number;
      source: 'connected' | 'static';
    }>[] = [];

    for (const binding of bindings) {
      const parsed = parseCidr(binding.ipCidr);
      if (!parsed) continue;
      candidates.push({
        destinationCidr: parsed.cidr,
        metric: 0,
        payload: {
          outIf: binding.iface,
          vlanId: binding.vlanId,
          source: 'connected',
        },
      });
    }

    for (const route of device.routes ?? []) {
      const outIf = device.interfaces.find((i) => i.id === route.outInterfaceId);
      if (!outIf) continue;
      candidates.push({
        destinationCidr: route.destinationCidr,
        metric: route.metric,
        payload: {
          outIf,
          nextHopIp: route.nextHopIp,
          source: 'static',
        },
      });
    }

    const matched = longestPrefixMatch(packet.dstIp, candidates);
    if (matched) {
      const nextHopIp = matched.payload.nextHopIp ?? packet.dstIp;
      const egressVlan =
        matched.payload.vlanId ?? resolveEgressVlan(matched.payload.outIf, nextHopIp);
      return {
        outIf: matched.payload.outIf,
        nextHopIp,
        egressVlan,
        note:
          matched.payload.source === 'connected'
            ? `Directly connected subnet ${matched.destinationCidr} via ${matched.payload.outIf.name}${egressVlan ? `.${egressVlan}` : ''}.`
            : `Matched route ${matched.destinationCidr} → next-hop ${nextHopIp} via ${matched.payload.outIf.name}${egressVlan ? `.${egressVlan}` : ''}.`,
      };
    }

    // Host default gateway fallback
    if (device.defaultGateway) {
      const gwBinding = bindings.find((b) => isIpInCidr(device.defaultGateway!, b.ipCidr));
      if (!gwBinding) {
        return {
          error: `${device.name} default gateway ${device.defaultGateway} is outside its configured subnet (${bindings[0].ipCidr}).`,
        };
      }
      return {
        outIf: gwBinding.iface,
        nextHopIp: device.defaultGateway,
        egressVlan: gwBinding.vlanId,
        note: `Remote subnet → forwarding via default gateway ${device.defaultGateway} (${gwBinding.iface.name}).`,
      };
    }

    return {
      error: `${device.name} has no route or default gateway for ${packet.dstIp}.`,
    };
  };

  let currentDevice = srcDevice;
  const l3Visited = new Set<string>([srcDevice.id]);
  let maxHops = 16;

  while (maxHops-- > 0) {
    const decision = pickRoutingDecision(currentDevice);
    if ('error' in decision) {
      pushHop({
        deviceId: currentDevice.id,
        deviceName: currentDevice.name,
        deviceType: currentDevice.type,
        layer: 'L3',
        action: 'DROP',
        ttl,
        detail: decision.error,
      });
      return {
        status: 'UNREACHABLE',
        summary: decision.error,
        srcIp,
        dstIp: packet.dstIp,
        protocol: packet.protocol,
        dstPort: packet.dstPort,
        hops,
        visitedLinkIds: [...visitedLinkIds],
        finalDeviceId: currentDevice.id,
      };
    }

    pushHop({
      deviceId: currentDevice.id,
      deviceName: currentDevice.name,
      deviceType: currentDevice.type,
      layer: 'L3',
      action: 'ROUTE_LOOKUP',
      egressInterface: decision.outIf.name,
      vlanId: decision.egressVlan,
      ttl,
      detail: decision.note,
    });

    const l2Result = findL2DeliveryPath(
      topology,
      currentDevice,
      decision.outIf,
      decision.egressVlan,
      decision.nextHopIp,
    );

    if (!l2Result.ok) {
      pushHop({
        deviceId: l2Result.failedAtDevice?.id ?? currentDevice.id,
        deviceName: l2Result.failedAtDevice?.name ?? currentDevice.name,
        deviceType: l2Result.failedAtDevice?.type ?? currentDevice.type,
        layer: 'L2',
        action: 'DROP',
        linkId: l2Result.linkId,
        ttl,
        detail: l2Result.reason,
      });
      return {
        status: 'UNREACHABLE',
        summary: l2Result.reason,
        srcIp,
        dstIp: packet.dstIp,
        protocol: packet.protocol,
        dstPort: packet.dstPort,
        hops,
        visitedLinkIds: [...visitedLinkIds],
        finalDeviceId: l2Result.failedAtDevice?.id ?? currentDevice.id,
      };
    }

    // Emit L2 switch traversal hops
    for (const swStep of l2Result.switchSteps) {
      const action = swStep.taggedIngress
        ? 'TAG_VLAN'
        : swStep.strippedEgress
          ? 'UNTAG_VLAN'
          : 'SWITCH_FORWARD';
      const vlanSummary = swStep.taggedIngress
        ? `Ingress access port ${swStep.inIf.name} tagged frame with VLAN ${swStep.internalVlan}; forwarded out ${swStep.outIf.name}${swStep.strippedEgress ? ' (untagged)' : ` (802.1Q trunk VLAN ${swStep.internalVlan})`}.`
        : `Trunk ingress ${swStep.inIf.name} (VLAN ${swStep.internalVlan}) → forwarded out ${swStep.outIf.name}${swStep.strippedEgress ? ` (untagged access VLAN ${swStep.internalVlan})` : ` (trunk VLAN ${swStep.internalVlan})`}.`;

      pushHop({
        deviceId: swStep.switchDevice.id,
        deviceName: swStep.switchDevice.name,
        deviceType: swStep.switchDevice.type,
        layer: 'L2',
        action,
        linkId: swStep.inLinkId,
        ingressInterface: swStep.inIf.name,
        egressInterface: swStep.outIf.name,
        vlanId: swStep.internalVlan,
        ttl,
        detail: vlanSummary,
      });
      visitedLinkIds.add(swStep.outLinkId);
    }

    const nextDevice = l2Result.targetDevice;
    pushHop({
      deviceId: nextDevice.id,
      deviceName: nextDevice.name,
      deviceType: nextDevice.type,
      layer: 'L2',
      action: 'ARP',
      linkId: l2Result.finalLinkId,
      ingressInterface: l2Result.targetIf.name,
      vlanId: l2Result.receivedVlan,
      ttl,
      detail: `Resolved ${decision.nextHopIp} → MAC ${l2Result.targetIf.mac} on ${nextDevice.name}:${l2Result.targetIf.name}.`,
    });

    // Evaluate Firewall ACL rules if present on the receiving node
    const rules = [...(nextDevice.firewallRules ?? [])].sort(
      (a, b) => a.priority - b.priority,
    );
    if (nextDevice.type === 'firewall' || rules.length > 0) {
      const matchedRule = rules.find((rule) => {
        if (rule.protocol !== 'ANY' && rule.protocol !== packet.protocol) return false;
        if (!isIpInCidr(srcIp, rule.srcCidr)) return false;
        if (!isIpInCidr(packet.dstIp, rule.dstCidr)) return false;
        if (rule.dstPort !== undefined && rule.dstPort !== packet.dstPort) return false;
        return true;
      });

      if (matchedRule) {
        if (matchedRule.action === 'DENY') {
          const msg = `Blocked by Rule #${matchedRule.priority} (${matchedRule.description}): DENY ${matchedRule.protocol}${matchedRule.dstPort ? `/${matchedRule.dstPort}` : ''} ${matchedRule.srcCidr} → ${matchedRule.dstCidr}.`;
          pushHop({
            deviceId: nextDevice.id,
            deviceName: nextDevice.name,
            deviceType: nextDevice.type,
            layer: 'ACL',
            action: 'ACL_DENY',
            ttl,
            detail: msg,
          });
          return {
            status: 'DROPPED',
            summary: msg,
            srcIp,
            dstIp: packet.dstIp,
            protocol: packet.protocol,
            dstPort: packet.dstPort,
            hops,
            visitedLinkIds: [...visitedLinkIds],
            finalDeviceId: nextDevice.id,
          };
        }
        pushHop({
          deviceId: nextDevice.id,
          deviceName: nextDevice.name,
          deviceType: nextDevice.type,
          layer: 'ACL',
          action: 'ACL_PERMIT',
          ttl,
          detail: `Permitted by Rule #${matchedRule.priority} (${matchedRule.description}).`,
        });
      } else if (nextDevice.type === 'firewall') {
        const defaultPolicy = nextDevice.defaultPolicy ?? 'DENY';
        if (defaultPolicy === 'DENY') {
          const msg = `Blocked by ${nextDevice.name} implicit default policy: DENY (no matching ALLOW rule for ${protoLabel} ${srcIp} → ${packet.dstIp}).`;
          pushHop({
            deviceId: nextDevice.id,
            deviceName: nextDevice.name,
            deviceType: nextDevice.type,
            layer: 'ACL',
            action: 'ACL_DENY',
            ttl,
            detail: msg,
          });
          return {
            status: 'DROPPED',
            summary: msg,
            srcIp,
            dstIp: packet.dstIp,
            protocol: packet.protocol,
            dstPort: packet.dstPort,
            hops,
            visitedLinkIds: [...visitedLinkIds],
            finalDeviceId: nextDevice.id,
          };
        }
        pushHop({
          deviceId: nextDevice.id,
          deviceName: nextDevice.name,
          deviceType: nextDevice.type,
          layer: 'ACL',
          action: 'ACL_PERMIT',
          ttl,
          detail: `Permitted by ${nextDevice.name} default policy (ALLOW).`,
        });
      }
    }

    // Check if nextDevice owns dstIp
    const nextBindings = getDeviceL3Bindings(nextDevice);
    if (nextBindings.some((b) => b.ip === packet.dstIp)) {
      if (
        (packet.protocol === 'TCP' || packet.protocol === 'UDP') &&
        nextDevice.listeningPorts
      ) {
        const listener = nextDevice.listeningPorts.find(
          (lp) => lp.protocol === packet.protocol && lp.port === packet.dstPort,
        );
        if (!listener) {
          const msg = `Reached ${nextDevice.name} (${packet.dstIp}), but port ${protoLabel} is closed (Connection Refused).`;
          pushHop({
            deviceId: nextDevice.id,
            deviceName: nextDevice.name,
            deviceType: nextDevice.type,
            layer: 'HOST',
            action: 'DROP',
            ttl,
            detail: msg,
          });
          return {
            status: 'REFUSED',
            summary: msg,
            srcIp,
            dstIp: packet.dstIp,
            protocol: packet.protocol,
            dstPort: packet.dstPort,
            hops,
            visitedLinkIds: [...visitedLinkIds],
            finalDeviceId: nextDevice.id,
          };
        }
        const okMsg = `Delivered ${protoLabel} to ${nextDevice.name} (${listener.service} listening on ${listener.protocol}/${listener.port}).`;
        pushHop({
          deviceId: nextDevice.id,
          deviceName: nextDevice.name,
          deviceType: nextDevice.type,
          layer: 'HOST',
          action: 'DELIVER',
          ttl,
          detail: okMsg,
        });
        return {
          status: 'DELIVERED',
          summary: okMsg,
          srcIp,
          dstIp: packet.dstIp,
          protocol: packet.protocol,
          dstPort: packet.dstPort,
          hops,
          visitedLinkIds: [...visitedLinkIds],
          finalDeviceId: nextDevice.id,
        };
      }

      const okMsg = `Delivered ${protoLabel} packet to ${nextDevice.name} (${packet.dstIp}).`;
      pushHop({
        deviceId: nextDevice.id,
        deviceName: nextDevice.name,
        deviceType: nextDevice.type,
        layer: 'HOST',
        action: 'DELIVER',
        ttl,
        detail: okMsg,
      });
      return {
        status: 'DELIVERED',
        summary: okMsg,
        srcIp,
        dstIp: packet.dstIp,
        protocol: packet.protocol,
        dstPort: packet.dstPort,
        hops,
        visitedLinkIds: [...visitedLinkIds],
        finalDeviceId: nextDevice.id,
      };
    }

    // Must forward further (L3 router or firewall)
    if (nextDevice.type === 'host') {
      const msg = `${nextDevice.name} received packet for ${packet.dstIp}, but IP forwarding is disabled on host.`;
      pushHop({
        deviceId: nextDevice.id,
        deviceName: nextDevice.name,
        deviceType: nextDevice.type,
        layer: 'HOST',
        action: 'DROP',
        ttl,
        detail: msg,
      });
      return {
        status: 'UNREACHABLE',
        summary: msg,
        srcIp,
        dstIp: packet.dstIp,
        protocol: packet.protocol,
        dstPort: packet.dstPort,
        hops,
        visitedLinkIds: [...visitedLinkIds],
        finalDeviceId: nextDevice.id,
      };
    }

    ttl -= 1;
    if (ttl <= 0) {
      const msg = `Packet dropped at ${nextDevice.name}: TTL expired in transit.`;
      pushHop({
        deviceId: nextDevice.id,
        deviceName: nextDevice.name,
        deviceType: nextDevice.type,
        layer: 'L3',
        action: 'DROP',
        ttl: 0,
        detail: msg,
      });
      return {
        status: 'DROPPED',
        summary: msg,
        srcIp,
        dstIp: packet.dstIp,
        protocol: packet.protocol,
        dstPort: packet.dstPort,
        hops,
        visitedLinkIds: [...visitedLinkIds],
        finalDeviceId: nextDevice.id,
      };
    }

    if (l3Visited.has(nextDevice.id)) {
      const msg = `Routing loop detected at ${nextDevice.name} while forwarding to ${packet.dstIp}.`;
      pushHop({
        deviceId: nextDevice.id,
        deviceName: nextDevice.name,
        deviceType: nextDevice.type,
        layer: 'L3',
        action: 'DROP',
        ttl,
        detail: msg,
      });
      return {
        status: 'DROPPED',
        summary: msg,
        srcIp,
        dstIp: packet.dstIp,
        protocol: packet.protocol,
        dstPort: packet.dstPort,
        hops,
        visitedLinkIds: [...visitedLinkIds],
        finalDeviceId: nextDevice.id,
      };
    }

    l3Visited.add(nextDevice.id);
    currentDevice = nextDevice;
  }

  return {
    status: 'DROPPED',
    summary: 'Maximum simulation hop limit exceeded.',
    srcIp,
    dstIp: packet.dstIp,
    protocol: packet.protocol,
    dstPort: packet.dstPort,
    hops,
    visitedLinkIds: [...visitedLinkIds],
  };
}
