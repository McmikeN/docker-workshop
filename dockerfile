# 1. Start from a lightweight Node.js base image
FROM node:20-alpine

# 2. Set the working directory inside the container
WORKDIR /app

# 3. Copy dependency manifests first (better layer caching)
COPY package*.json ./

# 4. Install only production dependencies
RUN npm install --production

# 5. Copy the rest of the application code
COPY . .

# 6. Document the port the app listens on
EXPOSE 3000

# 7. Command to run when the container starts
CMD ["node", "server.js"]