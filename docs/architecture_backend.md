
# Backend Implementation Guide

This file outlines the NestJS + Prisma architecture required to move this app from the `MockBackend` simulation to a real production environment.

## 1. Database Schema (Prisma)

```prisma
// schema.prisma

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

generator client {
  provider = "prisma-client-js"
}

model User {
  id            String    @id @default(uuid())
  email         String    @unique
  username      String
  avatarUrl     String?
  discriminator String
  createdAt     DateTime  @default(now())
  
  serversOwned  Server[]
  messages      Message[]
  memberships   ServerMember[]
}

model Server {
  id        String   @id @default(uuid())
  name      String
  iconUrl   String?
  ownerId   String
  owner     User     @relation(fields: [ownerId], references: [id])
  
  channels  Channel[]
  members   ServerMember[]
}

model Channel {
  id        String   @id @default(uuid())
  name      String
  type      ChannelType
  serverId  String
  server    Server   @relation(fields: [serverId], references: [id])
  messages  Message[]
}

model Message {
  id        String   @id @default(uuid())
  content   String
  authorId  String
  channelId String
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  
  author    User     @relation(fields: [authorId], references: [id])
  channel   Channel  @relation(fields: [channelId], references: [id])
}

model ServerMember {
  id        String   @id @default(uuid())
  userId    String
  serverId  String
  roles     String[] // JSON array of role IDs
  
  user      User     @relation(fields: [userId], references: [id])
  server    Server   @relation(fields: [serverId], references: [id])

  @@unique([userId, serverId])
}

enum ChannelType {
  TEXT
  VOICE
}
```

## 2. NestJS Gateway (Socket.IO)

```typescript
// chat.gateway.ts

@WebSocketGateway({ cors: true })
export class ChatGateway implements OnGatewayConnection {
  @WebSocketServer()
  server: Server;

  constructor(private authService: AuthService) {}

  async handleConnection(client: Socket) {
    const token = client.handshake.auth.token;
    try {
      const user = await this.authService.verifyToken(token);
      client.join(`user:${user.id}`);
      client.data.user = user;
    } catch {
      client.disconnect();
    }
  }

  @SubscribeMessage('joinChannel')
  handleJoinChannel(client: Socket, channelId: string) {
    // Check permissions via guard logic here
    client.join(`channel:${channelId}`);
  }

  @SubscribeMessage('sendMessage')
  async handleMessage(client: Socket, payload: { channelId: string; content: string }) {
    // Save to DB
    const msg = await prisma.message.create({ ... });
    // Broadcast
    this.server.to(`channel:${payload.channelId}`).emit('message', msg);
  }
}
```

## 3. WebRTC Signaling Logic

For production, you need a specific signaling gateway to exchange SDP offers/answers.

```typescript
// signaling.gateway.ts

@SubscribeMessage('offer')
handleOffer(client: Socket, payload: { targetId: string; sdp: any }) {
  this.server.to(`user:${payload.targetId}`).emit('offer', {
    senderId: client.data.user.id,
    sdp: payload.sdp
  });
}

@SubscribeMessage('ice-candidate')
handleIce(client: Socket, payload: { targetId: string; candidate: any }) {
  this.server.to(`user:${payload.targetId}`).emit('ice-candidate', {
    candidate: payload.candidate
  });
}
```
