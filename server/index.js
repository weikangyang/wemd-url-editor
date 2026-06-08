import { createServer } from "node:http";
import { createApp, loadEnvFile } from "./app.js";

loadEnvFile();

const port = Number(process.env.PORT || 3020);
const server = createServer(createApp());

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`端口 ${port} 已被占用。`);
    console.error(`如果页面已经打开，可以直接访问 http://localhost:${port}`);
    console.error("如果想重新启动，请先停止旧的 node server/index.js 进程，或在 .env 中改用其他 PORT。");
    process.exit(1);
  }

  throw error;
});

server.listen(port, () => {
  console.log(`WeMD AI Content Workspace running at http://localhost:${port}`);
});
