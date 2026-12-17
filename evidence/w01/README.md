# W01 本机验收记录

Windows 11 x64，系统版本 10.0.26100，Node.js 24.19.0，npm 11.17.0。本地基线 `903f821`，版本 0.1.0。按开发方案第 7.1 节，本次验收限于启动与文件分发。用户已确认按 Windows 结果推进下一任务。macOS 与 Linux 保留待测。

## 实际执行

| 命令 | 结果 | 依据 |
|---|---|---|
| `npm install` | 0 | 官方 npm 注册表，生成 package-lock.json |
| `npm run check` | 0 | TypeScript、6 项 Node 合同测试、原稿和文档索引检查 |
| `npm run build` | 0 | 主进程、隔离桥与 Vite 生产资源 |
| `npm run pack` | 0 | 首次写入可执行文件遇到临时占用，等待运行时解压后的文件锁释放后通过，保留 ASAR 完整性信息 |
| `npm run test:desktop` | 0 | [实际记录](w01-win32.json)、[启动页](welcome.png)、[文件窗口](document.png) |
| `npm run dist -- --prepackaged release/win-unpacked` | 0 | GitHub 连接超时，使用 npm 镜像的打包依赖后生成离线 NSIS 安装包。未签名、未安装、未发布 |

- TC-C01 启动部分通过。直接启动含运行时的免安装程序，无需服务器。验证四类打开入口、窗口沙箱、上下文隔离、Node 未暴露、原生菜单与退出。自动化使用临时用户数据目录，无需模型和账号。没有关停本机网络适配器，也未在无开发环境的干净系统上安装。
- TC-C02 文件分发部分通过。用带 BOM 的中文文件和第二份 JSON 实际启动多个进程。重复请求聚焦同一标签，二进制错误保留原件。通过原生菜单关闭标签，模拟系统选择框取消响应。未点击资源管理器的默认关联打开。四个专用编辑器的验收推迟到 R1。
- 免安装目录合计 375,439,729 字节。安装包 `X-Builder-0.1.0-win-x64.exe` 为 121,668,441 字节，SHA-256 为 `8647C9DA13FBBF411A84B7729574FF398536212BE7B2CA58E87D243FBF3E2002`。安装包留在本机 release 目录。重复构建的压缩时间与摘要可能变化。
- Electron Windows x64 运行时从 npm 镜像取得，核对 npm 官方 electron 包中 checksums.json 的 SHA-256 为 `79952d052efe63056a11e868b1261585222a2bad42591d92ee90e7c0e10d1178`。原生命令窗口使用系统文件选择框、单实例锁与 macOS 文件打开事件。沙箱和 IPC 设计参考 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security)。应用只分发打包内的 UI 资源。普通文件内容作为不执行的文本处理。

## 初始依赖

版本和 tarball 来源由根目录锁文件固定，表中为安装时读取的直接依赖许可证。正式分发前还需复核传递依赖与第三方声明。

| 组件 | 版本 | 许可证 |
|---|---|---|
| Electron / electron-builder | 45.8.1 / 26.18.0 | MIT |
| React / React DOM | 19.3.1 / 19.3.1 | MIT |
| Vite / esbuild / tsx | 8.4.4 / 0.27.7 / 4.23.16 | MIT |
| TypeScript / playwright-core | 5.9.3 / 1.66.0 | Apache-2.0 |
| lucide-react | 0.577.0 | ISC |
| @types/node / react / react-dom | 24.19.5 / 19.3.4 / 19.3.0 | MIT |

**降级与回退**　打包工具不可用时可先检验生产构建及本地 Electron 启动，不把该结果代替安装验收。特定系统的文件关联失败时保留系统文件选择器。若运行时无法可靠处理输入法、平台路径或沙箱，则停留在可验证的版本，保留文件服务和编辑器边界，独立更换外壳适配。W01 只读，回退不迁移用户文档。

