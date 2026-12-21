FROM node:24-alpine

WORKDIR /frontend

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 5173

# --host zaroori hai taaki aap laptop ke browser se container ko access kar sakein
CMD ["npm", "run", "dev", "--", "--host"]