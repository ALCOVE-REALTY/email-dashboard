# ONNX models used by this repo

Every model here is run locally via `onnxruntime-node` — never a paid/hosted
inference API. Each directory has its own `SHA256SUMS` file; a model's checksum
is verified before first load (`src/attendancePayroll/modelIntegrityService.js`)
— a mismatch disables the feature that needs it with a clear error, rather than
silently running against a swapped-out file.

## models/face-recognition/

| File | Source | Version | License | Size |
|---|---|---|---|---|
| `yunet.onnx` | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) — `face_detection_yunet_2023mar.onnx` | 2023mar | Apache-2.0 | ~0.23 MB |
| `sface.onnx` | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface) — `face_recognition_sface_2021dec.onnx` | 2021dec | Apache-2.0 | ~36.9 MB |

Used together for AttendX's production face-punch identity match (YuNet detects
+ aligns, SFace embeds a 128-float descriptor, cosine distance decides a
match) — chosen 2026-12 after a 3-model LFW benchmark (SFace+YuNet, AuraFace+
YuNet, face-api.js) for the best FRR at a strict FAR 0.01% operating point,
~50ms/frame, and an Apache-2.0 license. Replaces face-api.js's own recognition
model for identity matching; face-api.js stays client-side for UX only (face-box
guidance, the active-liveness-challenge yaw check) — never for the actual
identity decision, which now runs server-side only (`faceRecognitionService.js`).

The raw ONNX graphs here have no built-in pre/post-processing the way OpenCV's
C++ `cv2.FaceDetectorYN`/`cv2.FaceRecognizerSF` wrappers do — `faceRecognitionService.js`
re-implements YuNet's anchor-free box/keypoint decode and SFace's 5-point
ArcFace-template alignment entirely in JS. This was NOT reverse-engineered from
memory: every formula (box/keypoint decode, score, the alignment reference
template, the BGR→RGB preprocessing) was validated by running real images
through OpenCV's own reference implementation (a scratch-only local Python+
OpenCV setup, never shipped) as a ground-truth oracle, until the JS port matched
to within floating-point noise. See `scripts/check-attendance-payroll-face-recognition.js`
for the resulting regression tests.

## models/anti-spoof/

| File | Source | License | Size |
|---|---|---|---|
| `MiniFASNetV2.onnx` | [minivision-ai/Silent-Face-Anti-Spoofing](https://github.com/minivision-ai/Silent-Face-Anti-Spoofing) (converted to ONNX) | Apache-2.0 | ~1.7 MB |
| `MiniFASNetV1SE.onnx` | [minivision-ai/Silent-Face-Anti-Spoofing](https://github.com/minivision-ai/Silent-Face-Anti-Spoofing) (converted to ONNX) | Apache-2.0 | ~1.7 MB |

Server-side passive liveness (presentation-attack) scoring — see
`src/attendancePayroll/antiSpoofService.js`'s own header comment for the full
preprocessing/ensemble details.
