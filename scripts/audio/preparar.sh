#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
"${PYTHON:-python3.12}" -m venv .venv-audio
py=.venv-audio/bin/python
"$py" -m pip install 'demucs-onnx==0.3.4' 'imageio-ffmpeg==0.8.1' 'librosa==1.0.1' 'pretty-midi==0.2.11.post0' 'mir-eval==0.8.2' 'resampy==0.4.2' 'pedalboard==0.9.26' 'setuptools==80.9.0'
"$py" -m pip install 'sounddevice==0.5.3'
# Use Basic Pitch's bundled ONNX graph with the runtime installed by Demucs.
"$py" -m pip install --no-deps 'basic-pitch==0.4.0'
"$py" -c "from huggingface_hub import hf_hub_download; hf_hub_download('StemSplitio/htdemucs-6s-onnx', 'htdemucs_6s_fp16weights.onnx')"
"$py" -c "from basic_pitch import ICASSP_2022_MODEL_PATH; from basic_pitch.inference import Model; Model(ICASSP_2022_MODEL_PATH)"

"$py" -c "from scripts.audio.piano_alta_resolucion import model_path; model_path(offline=False)"
