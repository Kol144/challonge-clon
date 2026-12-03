FROM node:22-alpine

ENV NODE_ENV=production
ENV PORT=8080

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY server.js session-server.js session-service.js team-import.js brawl-connection.js brawl-stars.js index.html tournament-bracket.js tournament-sessions.js tournament-simulation.js tournament-export.js tournament-extras.css sessions-config.js bracket-app.js ./
COPY assets ./assets

EXPOSE 8080

CMD ["npm", "start"]
