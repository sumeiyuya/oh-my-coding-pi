declare module "*.css";
/** vite 的资产导入：pdfjs 的 worker 需要拿 URL 交给 Worker */
declare module "*?url" {
  const url: string;
  export default url;
}
