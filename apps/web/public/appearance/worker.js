/* global importScripts, Vision */
// One image per worker. Only self-hosted scripts, WASM and weights are allowed.
self.onmessage = async ({ data: bitmap }) => {
  let task;
  try {
    importScripts("/appearance/runtime/vision_bundle.js");
    const runtime = await Vision.FilesetResolver.forVisionTasks(
      "/appearance/runtime",
    );
    task = await Vision.FaceLandmarker.createFromOptions(runtime, {
      baseOptions: { modelAssetPath: "/appearance/face_landmarker.task" },
      runningMode: "IMAGE",
      numFaces: 2,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    });
    const { faceLandmarks } = task.detect(bitmap);
    self.postMessage(faceLandmarks);
  } catch {
    self.postMessage(null);
  } finally {
    bitmap.close();
    task?.close();
    self.close();
  }
};
