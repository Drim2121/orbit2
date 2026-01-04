
export const SYSTEM_ARCH_DOCS = `
# System Architecture

## 1. High-Level Architecture
- **Frontend**: Next.js (SSR/CSR), React, Zustand, Socket.IO Client.
- **Backend API**: NestJS (Monolith modular) or Microservices (if scale > 1M users).
- **Real-time**: Socket.IO Gateway (Stateful) for signaling & chat events.
- **Media**: SFU (Selective Forwarding Unit) like Mediasoup or Pion for scalable WebRTC.
- **DB**: PostgreSQL (Primary) + Redis (Cache/PubSub).

## 2. Real-time Data Flow
1. User connects -> WebSocket Handshake (Auth via JWT in handshake query).
2. Client joins Rooms based on Server/Channel IDs.
3. Message Sent -> REST API / WS Event -> Persisted to Postgres -> Pushed to Redis -> Broadcast to Channel Room subscribers.

## 3. WebRTC Signaling (Mesh vs SFU)
- **Small Scale (This Demo)**: Full Mesh (Peer-to-Peer). Each client connects to every other client.
- **Production Scale**: SFU. Clients send 1 stream to server, server forwards to others.
- Signaling happens over Socket.IO (offers, answers, ICE candidates).

## 4. Permission System (RBAC)
- Bitmask-based permissions (Discord style) or standard ACL.
- Middleware in NestJS guards routes based on User Roles linked to ServerId.

## 5. Scaling
- **Horizontal**: Multiple NestJS API nodes behind Nginx Load Balancer.
- **Socket Scaling**: Redis Adapter to broadcast events across multiple Socket.IO nodes.
- **DB Scaling**: Read Replicas for SELECT queries.
`;
