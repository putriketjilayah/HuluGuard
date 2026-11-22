PANDUAN PENEMPATAN MODEL COMPUTER VISION HULUGUARD

Alur Pengembangan Model (Untuk Pengembang):
1. Roboflow: Unggah foto logistik & sampah, beri bounding box 9 kelas, bagi train/valid/test, lalu ekspor format YOLO11.
2. Google Colab: Latih model YOLO11, validasi hasil, lalu ekspor ke format ONNX.
3. Integrasi ke HuluGuard: Simpan dua file hasil ekspor di folder ini (public/models/).

File yang Dibutuhkan:
1. best.onnx
   - Model YOLO11 dalam format ONNX
   - Input: 640x640 RGB (NCHW, normalisasi 0-1)
   - Output: [1, 13, 8400] (4 koordinat kotak + 9 skor kelas)

2. labels.txt
   - Daftar 9 nama kelas sesuai urutan indeks model, satu nama per baris:
     plastic_bottle
     plastic_packaging
     glass
     glass_waste
     metal_can
     other_waste
     plastic
     carton_packaging
     disposable_container

Catatan Mode Demo:
Selama file best.onnx dan labels.txt belum tersedia di folder /models/,
HuluGuard otomatis berjalan dalam MODE DEMO tanpa mengirim foto ke server eksternal.
