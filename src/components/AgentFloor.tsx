"use client";

import { useRef, useMemo, useState, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, Html, Line } from "@react-three/drei";
import * as THREE from "three";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";

const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL ?? "";
const AGENT_API_KEY = process.env.NEXT_PUBLIC_AGENT_API_KEY ?? "";

type AgentRecord = {
  _id: string;
  name: string;
  role: string;
  status: "online" | "busy" | "offline" | "coding" | "planning" | "reviewing" | "documenting" | "qaing" | "working";
  currentTaskTitle?: string;
  currentTaskStatus?: string;
  avatarUrl?: string | null;
  lastSeenAt: number;
};

const AGENT_STALE_MS = 45 * 60 * 1000;

type AgentState = "Working" | "Coding" | "Planning" | "Reviewing" | "Documenting" | "QAing" | "Waiting" | "Idle" | "Offline";

function deriveState(agent: AgentRecord): AgentState {
  if (agent.status === "offline") return "Offline";
  if (Date.now() - agent.lastSeenAt > AGENT_STALE_MS) return "Offline";
  // Explicit granular statuses take priority
  if (agent.status === "coding")      return "Coding";
  if (agent.status === "planning")    return "Planning";
  if (agent.status === "reviewing")   return "Reviewing";
  if (agent.status === "documenting") return "Documenting";
  if (agent.status === "qaing")       return "QAing";
  if (agent.status === "working")     return "Working";
  // Legacy broad statuses — derive from task context
  if (agent.currentTaskTitle) {
    if (agent.currentTaskStatus === "review") return "Reviewing";
    if (agent.currentTaskStatus === "in_progress" || agent.currentTaskStatus === "assigned") return "Working";
    return "Waiting";
  }
  if (agent.status === "busy") return "Planning";
  return "Idle";
}

const STATUS_GLOW: Record<AgentRecord["status"], string> = {
  online:      "#34d399",
  busy:        "#38bdf8",
  offline:     "#71717a",
  coding:      "#60a5fa",
  planning:    "#a78bfa",
  reviewing:   "#2dd4bf",
  documenting: "#fbbf24",
  qaing:       "#fb923c",
  working:     "#38bdf8",
};

const STATE_BADGE_STYLE: Record<AgentState, { bg: string; color: string }> = {
  Working:     { bg: "rgba(14,116,190,0.8)",   color: "#bae6fd" },
  Coding:      { bg: "rgba(37,99,235,0.8)",    color: "#bfdbfe" },
  Planning:    { bg: "rgba(109,40,217,0.8)",   color: "#ddd6fe" },
  Reviewing:   { bg: "rgba(13,148,136,0.8)",   color: "#99f6e4" },
  Documenting: { bg: "rgba(161,98,7,0.8)",     color: "#fde68a" },
  QAing:       { bg: "rgba(194,65,12,0.8)",    color: "#fed7aa" },
  Waiting:     { bg: "rgba(63,63,70,0.8)",     color: "#a1a1aa" },
  Idle:        { bg: "rgba(39,39,42,0.8)",     color: "#a1a1aa" },
  Offline:     { bg: "rgba(80,80,90,0.8)",      color: "#a1a1aa" },
};

// ─── Floor ────────────────────────────────────────────────────────────────────

function Floor() {
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow position={[0, -0.01, 0]}>
        <planeGeometry args={[26, 22]} />
        <meshStandardMaterial color="#080c12" roughness={0.95} />
      </mesh>
      <gridHelper args={[26, 26, "#111927", "#0d1520"]} position={[0, 0, 0]} />
    </group>
  );
}

// ─── Desk ─────────────────────────────────────────────────────────────────────

function Desk({
  position,
  isBoss,
  isWorking,
}: {
  position: [number, number, number];
  isBoss?: boolean;
  isWorking?: boolean;
}) {
  const scale: [number, number, number] = isBoss ? [1.3, 1, 1.3] : [1, 1, 1];

  const screenRef = useRef<THREE.Mesh>(null!);
  const line0Ref  = useRef<THREE.Mesh>(null!);
  const line1Ref  = useRef<THREE.Mesh>(null!);
  const line2Ref  = useRef<THREE.Mesh>(null!);

  useFrame((state) => {
    if (!isWorking) return;
    const t = state.clock.elapsedTime;

    // Pulse screen emissive + color-shift toward green (code vibes)
    if (screenRef.current) {
      const mat = screenRef.current.material as THREE.MeshStandardMaterial;
      const pulse = 2.2 + Math.sin(t * 4.5) * 1.1;
      mat.emissiveIntensity = pulse;
      const g = 0.13 + Math.sin(t * 2.3) * 0.07;
      mat.emissive.setRGB(0.04, g, 0.24 + Math.sin(t * 3.1) * 0.06);
    }

    // Scroll glow lines vertically (simulate code running)
    const lineRefs = [line0Ref, line1Ref, line2Ref];
    lineRefs.forEach((ref, i) => {
      if (!ref.current) return;
      const range = 0.17;
      const speed = 0.055 + i * 0.02;
      const phase = i / 3;
      const offset = ((t * speed + phase) % 1) * range - range / 2;
      ref.current.position.y = 0.79 + offset;
      // Fade lines near screen edges
      const mat = ref.current.material as THREE.MeshStandardMaterial;
      mat.opacity = 0.15 + 0.25 * Math.abs(Math.sin(t * 1.8 + i));
    });
  });

  return (
    <group position={position} scale={scale}>
      {/* Surface */}
      <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.5, 0.07, 0.85]} />
        <meshStandardMaterial color="#131b28" roughness={0.6} metalness={0.15} />
      </mesh>
      {/* Surface edge highlight */}
      <mesh position={[0, 0.455, 0]}>
        <boxGeometry args={[1.5, 0.004, 0.85]} />
        <meshStandardMaterial color="#1e3a5f" emissive="#1e3a5f" emissiveIntensity={1} transparent opacity={0.5} />
      </mesh>
      {/* Legs */}
      {(([[-0.65, -0.35], [0.65, -0.35], [-0.65, 0.35], [0.65, 0.35]] as [number, number][]).map(([x, z], i) => (
        <mesh key={i} position={[x, 0.2, z]} castShadow>
          <boxGeometry args={[0.055, 0.42, 0.055]} />
          <meshStandardMaterial color="#0d1421" roughness={0.8} />
        </mesh>
      )))}
      {/* Monitor frame */}
      <mesh position={[0, 0.79, -0.3]} castShadow>
        <boxGeometry args={[0.72, 0.46, 0.045]} />
        <meshStandardMaterial color="#0a0d14" roughness={0.3} metalness={0.6} />
      </mesh>
      {/* Monitor screen */}
      <mesh ref={screenRef} position={[0, 0.79, -0.275]}>
        <planeGeometry args={[0.64, 0.38]} />
        <meshStandardMaterial
          color="#060e1a"
          emissive="#0a1e38"
          emissiveIntensity={2}
          transparent
          opacity={0.95}
        />
      </mesh>
      {/* Screen inner glow lines */}
      <mesh ref={line0Ref} position={[0, 0.71, -0.272]}>
        <planeGeometry args={[0.5, 0.015]} />
        <meshStandardMaterial color="#1a4a8a" emissive="#1a4a8a" emissiveIntensity={3} transparent opacity={0.3} />
      </mesh>
      <mesh ref={line1Ref} position={[0, 0.79, -0.272]}>
        <planeGeometry args={[0.5, 0.015]} />
        <meshStandardMaterial color="#1a4a8a" emissive="#1a4a8a" emissiveIntensity={3} transparent opacity={0.3} />
      </mesh>
      <mesh ref={line2Ref} position={[0, 0.87, -0.272]}>
        <planeGeometry args={[0.5, 0.015]} />
        <meshStandardMaterial color="#1a4a8a" emissive="#1a4a8a" emissiveIntensity={3} transparent opacity={0.3} />
      </mesh>
      {/* Monitor stand */}
      <mesh position={[0, 0.57, -0.3]}>
        <boxGeometry args={[0.055, 0.16, 0.055]} />
        <meshStandardMaterial color="#0a0d14" />
      </mesh>
      {/* Stand base */}
      <mesh position={[0, 0.485, -0.3]}>
        <boxGeometry args={[0.22, 0.012, 0.12]} />
        <meshStandardMaterial color="#0a0d14" metalness={0.5} />
      </mesh>
      {/* Keyboard */}
      <mesh position={[0, 0.455, 0.1]}>
        <boxGeometry args={[0.55, 0.018, 0.22]} />
        <meshStandardMaterial color="#0d1218" roughness={0.7} />
      </mesh>
    </group>
  );
}

// ─── Lobster ──────────────────────────────────────────────────────────────────

function Lobster({
  position,
  status,
  agentState,
}: {
  position: [number, number, number];
  status: AgentRecord["status"];
  agentState: AgentState;
}) {
  const groupRef = useRef<THREE.Group>(null!);
  const isWorking = agentState === "Working" || agentState === "Coding" || agentState === "Planning" || agentState === "Reviewing" || agentState === "Documenting" || agentState === "QAing";

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = state.clock.elapsedTime;
    const base = position[1];
    if (isWorking) {
      groupRef.current.position.y = base + Math.sin(t * 4) * 0.025;
    } else if (status === "online") {
      groupRef.current.position.y = base + Math.sin(t * 1.8) * 0.012;
    } else {
      groupRef.current.position.y = base;
    }
  });

  const shell = "#c0392b";
  const dark  = "#922b21";

  return (
    <group ref={groupRef} position={position}>
      {/* Tail fan segments */}
      {([0, 0.07, 0.14] as number[]).map((offset, i) => (
        <mesh key={i} position={[0, 0.08 + i * 0.04, 0.18 + offset * 0.6]} rotation={[0.15 * i, 0, 0]}>
          <boxGeometry args={[0.2 - i * 0.04, 0.09, 0.09]} />
          <meshStandardMaterial color={dark} roughness={0.65} />
        </mesh>
      ))}
      {/* Abdomen */}
      <mesh position={[0, 0.16, 0.08]}>
        <capsuleGeometry args={[0.11, 0.12, 4, 8]} />
        <meshStandardMaterial color={shell} roughness={0.5} metalness={0.1} />
      </mesh>
      {/* Cephalothorax (main body) */}
      <mesh position={[0, 0.28, -0.04]}>
        <capsuleGeometry args={[0.13, 0.18, 4, 8]} />
        <meshStandardMaterial color={shell} roughness={0.45} metalness={0.12} />
      </mesh>
      {/* Rostrum (nose spike) */}
      <mesh position={[0, 0.38, -0.19]} rotation={[0.6, 0, 0]}>
        <coneGeometry args={[0.025, 0.14, 6]} />
        <meshStandardMaterial color={dark} />
      </mesh>
      {/* Eye stalks */}
      {([-0.06, 0.06] as number[]).map((x, i) => (
        <group key={i} position={[x, 0.44, -0.14]}>
          <mesh>
            <cylinderGeometry args={[0.013, 0.013, 0.07, 6]} />
            <meshStandardMaterial color={shell} />
          </mesh>
          <mesh position={[0, 0.055, 0]}>
            <sphereGeometry args={[0.025, 7, 7]} />
            <meshStandardMaterial color="#0d0000" emissive="#cc0000" emissiveIntensity={0.8} />
          </mesh>
        </group>
      ))}
      {/* Antennae */}
      {([-0.07, 0.07] as number[]).map((x, i) => (
        <mesh key={i} position={[x, 0.45, -0.16]} rotation={[0.7, i === 0 ? -0.25 : 0.25, i === 0 ? -0.15 : 0.15]}>
          <cylinderGeometry args={[0.005, 0.003, 0.35, 4]} />
          <meshStandardMaterial color={shell} />
        </mesh>
      ))}
      {/* Claws */}
      {([-1, 1] as number[]).map((side) => (
        <group key={side} position={[side * 0.22, 0.27, -0.05]}>
          {/* Upper arm */}
          <mesh rotation={[0.2, 0, side * 0.5]}>
            <cylinderGeometry args={[0.032, 0.026, 0.2, 6]} />
            <meshStandardMaterial color={shell} roughness={0.5} />
          </mesh>
          {/* Claw top */}
          <mesh position={[side * 0.1, -0.08, -0.04]} rotation={[0.2, 0, side * 0.9]}>
            <boxGeometry args={[0.14, 0.055, 0.075]} />
            <meshStandardMaterial color={dark} roughness={0.5} />
          </mesh>
          {/* Claw bottom */}
          <mesh position={[side * 0.12, -0.14, -0.02]} rotation={[0.1, 0, side * 1.1]}>
            <boxGeometry args={[0.1, 0.04, 0.065]} />
            <meshStandardMaterial color={dark} roughness={0.5} />
          </mesh>
        </group>
      ))}
      {/* Walking legs (3 pairs, small) */}
      {([-0.09, -0.03, 0.03] as number[]).map((z, row) =>
        ([-1, 1] as number[]).map((side) => (
          <mesh
            key={`${row}-${side}`}
            position={[side * 0.14, 0.14, z + 0.02]}
            rotation={[0.3, 0, side * 0.6]}
          >
            <cylinderGeometry args={[0.012, 0.008, 0.16, 4]} />
            <meshStandardMaterial color={dark} roughness={0.7} />
          </mesh>
        ))
      )}
    </group>
  );
}

// ─── Human (Operator) ─────────────────────────────────────────────────────────

function Human({
  position,
  status,
}: {
  position: [number, number, number];
  status: AgentRecord["status"];
}) {
  const groupRef = useRef<THREE.Group>(null!);

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = state.clock.elapsedTime;
    groupRef.current.position.y = position[1] + Math.sin(t * 1.3) * 0.009;
  });

  return (
    <group ref={groupRef} position={position}>
      {/* Shoes */}
      {([-0.07, 0.07] as number[]).map((x, i) => (
        <mesh key={i} position={[x, 0.03, 0.04]}>
          <boxGeometry args={[0.07, 0.04, 0.14]} />
          <meshStandardMaterial color="#0a0a0a" roughness={0.8} />
        </mesh>
      ))}
      {/* Legs */}
      {([-0.07, 0.07] as number[]).map((x, i) => (
        <mesh key={i} position={[x, 0.19, 0]}>
          <capsuleGeometry args={[0.043, 0.22, 4, 6]} />
          <meshStandardMaterial color="#1e3a5f" roughness={0.7} />
        </mesh>
      ))}
      {/* Torso */}
      <mesh position={[0, 0.44, 0]}>
        <capsuleGeometry args={[0.1, 0.22, 4, 8]} />
        <meshStandardMaterial color="#1a4a8a" roughness={0.65} />
      </mesh>
      {/* Collar */}
      <mesh position={[0, 0.56, 0]}>
        <cylinderGeometry args={[0.055, 0.07, 0.05, 8]} />
        <meshStandardMaterial color="#0d2040" />
      </mesh>
      {/* Arms */}
      {([-1, 1] as number[]).map((side) => (
        <group key={side}>
          <mesh position={[side * 0.18, 0.44, 0]} rotation={[0.1, 0, side * 0.35]}>
            <capsuleGeometry args={[0.035, 0.22, 4, 6]} />
            <meshStandardMaterial color="#1a4a8a" roughness={0.65} />
          </mesh>
          {/* Hands */}
          <mesh position={[side * 0.24, 0.31, 0.04]}>
            <sphereGeometry args={[0.04, 7, 7]} />
            <meshStandardMaterial color="#c8956a" roughness={0.6} />
          </mesh>
        </group>
      ))}
      {/* Neck */}
      <mesh position={[0, 0.63, 0]}>
        <cylinderGeometry args={[0.036, 0.042, 0.065, 7]} />
        <meshStandardMaterial color="#c8956a" roughness={0.55} />
      </mesh>
      {/* Head */}
      <mesh position={[0, 0.75, 0]}>
        <sphereGeometry args={[0.115, 10, 10]} />
        <meshStandardMaterial color="#c8956a" roughness={0.55} />
      </mesh>
      {/* Hair */}
      <mesh position={[0, 0.83, -0.012]} scale={[1, 0.65, 1]}>
        <sphereGeometry args={[0.1, 9, 9]} />
        <meshStandardMaterial color="#0a0500" roughness={0.9} />
      </mesh>
      {/* Eyes */}
      {([-0.042, 0.042] as number[]).map((x, i) => (
        <mesh key={i} position={[x, 0.755, -0.1]}>
          <sphereGeometry args={[0.018, 7, 7]} />
          <meshStandardMaterial color="#1a0a00" />
        </mesh>
      ))}
    </group>
  );
}

// ─── Status Orb ───────────────────────────────────────────────────────────────

function StatusOrb({
  position,
  status,
  agentState,
}: {
  position: [number, number, number];
  status: AgentRecord["status"];
  agentState: AgentState;
}) {
  const meshRef = useRef<THREE.Mesh>(null!);
  const color = agentState === "Offline" ? "#71717a" : STATUS_GLOW[status];

  useFrame((state) => {
    if (!meshRef.current) return;
    meshRef.current.position.y = position[1] + Math.sin(state.clock.elapsedTime * 2.5) * 0.045;
  });

  return (
    <mesh ref={meshRef} position={position}>
      <sphereGeometry args={[0.055, 8, 8]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={3} />
      <pointLight color={color} intensity={0.6} distance={1.2} decay={2} />
    </mesh>
  );
}

// ─── Agent Station ────────────────────────────────────────────────────────────

function AgentStation({
  agent,
  position,
  isOwner = false,
}: {
  agent: AgentRecord;
  position: [number, number, number];
  isOwner?: boolean;
}) {
  const agentState = deriveState(agent);
  const charPos: [number, number, number] = [position[0], position[1] + 0.44, position[2] + 0.25];
  const orbPos: [number, number, number] = [position[0], position[1] + 1.45, position[2] + 0.25];
  const labelPos: [number, number, number] = [position[0], position[1] + 1.68, position[2] + 0.25];
  const badgeStyle = STATE_BADGE_STYLE[agentState];
  const isWorking = agentState === "Working" || agentState === "Coding" || agentState === "Planning" || agentState === "Reviewing" || agentState === "Documenting" || agentState === "QAing";

  return (
    <group>
      <Desk position={position} isBoss={isOwner} isWorking={isWorking} />
      {isOwner ? (
        <Human position={charPos} status={agent.status} />
      ) : (
        <Lobster position={charPos} status={agent.status} agentState={agentState} />
      )}
      <StatusOrb position={orbPos} status={agent.status} agentState={agentState} />

      <Html position={labelPos} center style={{ pointerEvents: "none", background: "transparent" }}>
        <div style={{ textAlign: "center", whiteSpace: "nowrap", userSelect: "none", background: "transparent" }}>
          {/* Role title */}
          <div
            style={{
              fontSize: "9px",
              fontWeight: 500,
              color: "#64748b",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              marginBottom: "2px",
            }}
          >
            {agent.role}
          </div>
          {/* Name tag */}
          <div
            style={{
              fontSize: "11px",
              fontWeight: 700,
              color: "#f1f5f9",
              background: "rgba(5,10,20,0.85)",
              padding: "3px 10px",
              borderRadius: "7px",
              backdropFilter: "blur(6px)",
              border: "1px solid rgba(255,255,255,0.08)",
              letterSpacing: "0.03em",
            }}
          >
            {agent.avatarUrl ? (
              <img
                src={agent.avatarUrl}
                alt=""
                style={{
                  width: "14px",
                  height: "14px",
                  borderRadius: "50%",
                  objectFit: "cover",
                  display: "inline-block",
                  verticalAlign: "middle",
                  marginRight: "4px",
                }}
              />
            ) : (
              isOwner ? "👤 " : "🦞 "
            )}
            {agent.name}
          </div>
          {/* State badge */}
          <div
            style={{
              fontSize: "9px",
              fontWeight: 600,
              color: badgeStyle.color,
              background: badgeStyle.bg,
              padding: "2px 7px",
              borderRadius: "5px",
              marginTop: "3px",
              backdropFilter: "blur(4px)",
              letterSpacing: "0.06em",
              textTransform: "uppercase",
            }}
          >
            {agentState}
          </div>
          {/* Current task */}
          {agent.currentTaskTitle && (
            <div
              style={{
                fontSize: "9px",
                color: "#94a3b8",
                background: "rgba(5,10,20,0.75)",
                padding: "2px 7px",
                borderRadius: "5px",
                marginTop: "2px",
                maxWidth: "130px",
                overflow: "hidden",
                textOverflow: "ellipsis",
                backdropFilter: "blur(4px)",
              }}
            >
              {agent.currentTaskTitle.length > 30
                ? agent.currentTaskTitle.slice(0, 30) + "…"
                : agent.currentTaskTitle}
            </div>
          )}
        </div>
      </Html>
    </group>
  );
}

// ─── Floor Network Lines ───────────────────────────────────────────────────────
// Orthogonal (right-angle) circuit-board traces on the floor grid

function FloorNetworkLines({
  ownerPos,
  mainOpPos,
  crewPositions,
}: {
  ownerPos: [number, number, number];
  mainOpPos: [number, number, number];
  crewPositions: [number, number, number][];
}) {
  const y = 0.006; // just above the floor grid

  // Owner → MainOp: straight along Z (same X)
  const ownerToMainOp: [number, number, number][] = [
    [ownerPos[0], y, ownerPos[2]],
    [mainOpPos[0], y, mainOpPos[2]],
  ];

  // MainOp → each crew: L-shaped right-angle path
  const crewPaths = crewPositions.map((cp): [number, number, number][] => [
    [mainOpPos[0], y, mainOpPos[2]],
    [cp[0], y, mainOpPos[2]], // run along X to crew's column
    [cp[0], y, cp[2]],        // then down Z to crew's row
  ]);

  return (
    <group>
      <Line points={ownerToMainOp} color="#3b82f6" lineWidth={1.8} opacity={0.6} />
      {crewPaths.map((pts, i) => (
        <Line key={i} points={pts} color="#1e40af" lineWidth={1.2} opacity={0.4} />
      ))}
    </group>
  );
}

// ─── Ceiling Lights ───────────────────────────────────────────────────────────

function CeilingLight({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh>
        <boxGeometry args={[0.6, 0.04, 0.2]} />
        <meshStandardMaterial color="#ffffff" emissive="#aaccff" emissiveIntensity={2} />
      </mesh>
      <pointLight color="#6699ff" intensity={1.2} distance={6} decay={2} />
    </group>
  );
}

// ─── Floor Chat Overlay ────────────────────────────────────────────────────────

interface FloorChatMsg {
  id: string;
  role: "user" | "assistant";
  body: string;
  isStreaming: boolean;
}

function FloorChat() {
  const activeConversation = useQuery(api.chat.getActiveConversation, { channel: "web" });
  const conversationId = activeConversation?._id as Id<"conversations"> | undefined;
  const storedMessages = useQuery(
    api.chat.listChatMessages,
    conversationId ? { conversationId } : "skip"
  );

  const createConversation = useMutation(api.chat.createConversation);
  const sendChatMessage = useMutation(api.chat.sendChatMessage);

  const [localMessages, setLocalMessages] = useState<FloorChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(true);
  const sessionIdRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeConversation?.sessionId) {
      sessionIdRef.current = activeConversation.sessionId;
    }
  }, [activeConversation?.sessionId]);

  // Last 20 stored messages + in-flight locals
  const historyMessages: FloorChatMsg[] = (storedMessages ?? []).slice(-20).map((m) => ({
    id: m._id,
    role: m.role as "user" | "assistant",
    body: m.body,
    isStreaming: false,
  }));
  const displayMessages = [...historyMessages, ...localMessages];

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [displayMessages.length, displayMessages.at?.(-1)?.body]);

  async function send() {
    const text = input.trim();
    if (!text || isLoading) return;

    setIsLoading(true);
    setInput("");

    let convId = conversationId;
    if (!convId) convId = await createConversation({ channel: "web" });

    await sendChatMessage({ conversationId: convId, role: "user", body: text });

    const assistantId = `local-${Date.now()}`;
    const assistantMsg: FloorChatMsg = { id: assistantId, role: "assistant", body: "", isStreaming: true };
    setLocalMessages([assistantMsg]);

    const controller = new AbortController();
    abortRef.current = controller;
    let finalText = "";
    let finalSessionId = sessionIdRef.current;

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (AGENT_API_KEY) headers["Authorization"] = `Bearer ${AGENT_API_KEY}`;

      const res = await fetch(`${AGENT_URL}/chat`, {
        method: "POST",
        headers,
        body: JSON.stringify({ message: text, sessionId: sessionIdRef.current }),
        signal: controller.signal,
      });

      if (!res.ok) throw new Error(`${res.status}`);

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const raw = line.slice(6).trim();
          if (raw === "[DONE]") break;
          try {
            const payload = JSON.parse(raw);
            if (payload.sessionId) {
              sessionIdRef.current = payload.sessionId;
              finalSessionId = payload.sessionId;
            }
            if (payload.text) {
              finalText += payload.text;
              setLocalMessages([{ ...assistantMsg, body: finalText }]);
            }
          } catch { /* skip malformed chunk */ }
        }
      }

      setLocalMessages([{ ...assistantMsg, body: finalText, isStreaming: false }]);

      if (finalText) {
        await sendChatMessage({
          conversationId: convId,
          role: "assistant",
          body: finalText,
          sessionId: finalSessionId ?? undefined,
        });
      }

      setLocalMessages([]);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setLocalMessages([{ ...assistantMsg, body: "[connection error]", isStreaming: false }]);
      } else {
        setLocalMessages([]);
      }
    }

    abortRef.current = null;
    setIsLoading(false);
    inputRef.current?.focus();
  }

  return (
    <div
      style={{
        position: "absolute",
        bottom: 16,
        left: 16,
        zIndex: 10,
        width: 320,
        fontFamily: "'Fira Code', 'Fira Mono', 'Cascadia Code', monospace",
        fontSize: 12,
        pointerEvents: "auto",
      }}
    >
      {/* Toggle header */}
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        style={{
          width: "100%",
          textAlign: "left",
          background: "rgba(8,14,28,0.88)",
          border: "1px solid rgba(56,189,248,0.35)",
          borderBottom: isOpen ? "none" : "1px solid rgba(56,189,248,0.35)",
          borderRadius: isOpen ? "8px 8px 0 0" : "8px",
          color: "#38bdf8",
          padding: "5px 10px",
          cursor: "pointer",
          fontSize: 11,
          letterSpacing: "0.06em",
          display: "flex",
          alignItems: "center",
          gap: 6,
        }}
      >
        <span>💬</span>
        <span style={{ flex: 1 }}>DEMETRIUS</span>
        {isLoading && (
          <span style={{ color: "#7dd3fc", fontSize: 10, animation: "pulse 1s infinite" }}>■■■</span>
        )}
        <span style={{ opacity: 0.6 }}>{isOpen ? "▾" : "▸"}</span>
      </button>

      {isOpen && (
        <>
          {/* Messages log */}
          <div
            ref={scrollRef}
            style={{
              background: "rgba(5,10,20,0.82)",
              backdropFilter: "blur(10px)",
              border: "1px solid rgba(56,189,248,0.18)",
              borderTop: "none",
              padding: "8px",
              height: 160,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 3,
              scrollbarWidth: "none",
            }}
          >
            {displayMessages.length === 0 && (
              <span style={{ color: "#334155", fontSize: 11 }}>// send a message to your agent</span>
            )}
            {displayMessages.map((msg) => (
              <div key={msg.id} style={{ lineHeight: 1.5, wordBreak: "break-word" }}>
                <span
                  style={{
                    color: msg.role === "user" ? "#7dd3fc" : "#64748b",
                    marginRight: 4,
                    userSelect: "none",
                  }}
                >
                  {msg.role === "user" ? "[you]" : "[agent]"}
                </span>
                <span style={{ color: msg.role === "user" ? "#e2e8f0" : "#94a3b8" }}>
                  {msg.isStreaming && !msg.body ? "▋" : msg.body}
                </span>
              </div>
            ))}
          </div>

          {/* Input row */}
          <div style={{ display: "flex" }}>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); void send(); }
              }}
              placeholder="say something..."
              disabled={isLoading}
              style={{
                flex: 1,
                background: "rgba(5,10,20,0.92)",
                border: "1px solid rgba(56,189,248,0.22)",
                borderTop: "none",
                borderRight: "none",
                borderRadius: "0 0 0 8px",
                color: "#e2e8f0",
                padding: "6px 10px",
                fontSize: 12,
                fontFamily: "inherit",
                outline: "none",
              }}
            />
            <button
              type="button"
              onClick={() => void send()}
              disabled={isLoading || !input.trim()}
              style={{
                background: isLoading || !input.trim() ? "rgba(56,189,248,0.12)" : "rgba(56,189,248,0.75)",
                border: "1px solid rgba(56,189,248,0.22)",
                borderTop: "none",
                borderLeft: "none",
                borderRadius: "0 0 8px 0",
                color: "#fff",
                padding: "6px 14px",
                cursor: isLoading || !input.trim() ? "not-allowed" : "pointer",
                fontSize: 14,
                fontFamily: "inherit",
                transition: "background 0.15s",
              }}
            >
              ↵
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Main export ──────────────────────────────────────────────────────────────

export default function AgentFloor({ agents }: { agents: AgentRecord[] }) {
  // Use role field — do not hardcode names
  const owner   = agents.find((a) => a.role === "Owner");
  const mainOp  = agents.find((a) => a.role === "Main Operator");
  const crew    = useMemo(
    () => agents.filter((a) => a.role !== "Owner" && a.role !== "Main Operator"),
    [agents],
  );

  // Owner at front-center, Main Operator directly behind, crew in back row
  const ownerStationPos: [number, number, number] = [0, 0, 1.8];
  const mainOpStationPos: [number, number, number] = [0, 0, -0.6];

  const crewPositions: [number, number, number][] = useMemo(() => {
    const count = crew.length;
    const spread = (count - 1) * 2.4;
    return crew.map((_, i) => {
      const x = -spread / 2 + i * 2.4;
      return [x, 0, -3.0];
    });
  }, [crew.length]);

  return (
    <div style={{ width: "100%", height: "100%", minHeight: 0, position: "relative" }}>
      <Canvas
        shadows
        camera={{ position: [0, 5.5, 10], fov: 58 }}
        style={{ background: "#060a10", borderRadius: "12px" }}
        gl={{ antialias: true }}
      >
        {/* Ambient + directional */}
        <ambientLight intensity={0.18} />
        <directionalLight
          position={[6, 12, 6]}
          intensity={0.7}
          castShadow
          shadow-mapSize={[1024, 1024]}
        />

        {/* Ceiling accent lights */}
        <CeilingLight position={[-4, 4.5, -1]} />
        <CeilingLight position={[0, 4.5, -1]} />
        <CeilingLight position={[4, 4.5, -1]} />
        <CeilingLight position={[-2, 4.5, 2]} />
        <CeilingLight position={[2, 4.5, 2]} />

        {/* Subtle blue fill */}
        <pointLight position={[0, 5, 0]} intensity={0.4} color="#2244aa" distance={16} decay={2} />

        <Floor />

        {/* Owner desk — front center */}
        {owner && (
          <AgentStation agent={owner} position={ownerStationPos} isOwner />
        )}

        {/* Main Operator desk — directly behind owner */}
        {mainOp && (
          <AgentStation agent={mainOp} position={mainOpStationPos} />
        )}

        {/* Crew desks — back row */}
        {crew.map((agent, i) => (
          <AgentStation key={agent._id} agent={agent} position={crewPositions[i]} />
        ))}

        {/* Floor network traces */}
        {owner && mainOp && (
          <FloorNetworkLines
            ownerPos={ownerStationPos}
            mainOpPos={mainOpStationPos}
            crewPositions={crewPositions}
          />
        )}

        <OrbitControls
          makeDefault
          minPolarAngle={Math.PI / 8}
          maxPolarAngle={Math.PI / 2.1}
          minDistance={4}
          maxDistance={20}
          target={[0, 0, -1.5]}
          enablePan={false}
        />
      </Canvas>

      {/* Game chat overlay — sits over the canvas, bottom-left */}
      <FloorChat />
    </div>
  );
}
