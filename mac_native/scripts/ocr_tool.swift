import Foundation
import Vision
import ImageIO
import PDFKit
import CoreGraphics

struct FileOCRResult: Codable {
    let path: String
    let text: String
    let confidence: Double
    let lineCount: Int
}

struct OCRResponse: Codable {
    let files: [FileOCRResult]
    let combinedText: String
    let averageConfidence: Double
    let error: String?
}

func recognizeCGImage(_ cgImage: CGImage) -> (String, Double, Int) {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.recognitionLanguages = ["en-IN", "en-US"]
    
    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    do {
        try handler.perform([request])
    } catch {
        return ("", 0.0, 0)
    }
    
    guard let observations = request.results, !observations.isEmpty else {
        return ("", 0.0, 0)
    }
    
    var lines: [String] = []
    var totalConf: Double = 0.0
    for obs in observations {
        if let candidate = obs.topCandidates(1).first {
            lines.append(candidate.string)
            totalConf += Double(candidate.confidence)
        }
    }
    let avg = lines.isEmpty ? 0.0 : totalConf / Double(lines.count)
    return (lines.joined(separator: "\n"), avg, lines.count)
}

func downscaleIfNeeded(_ cgImage: CGImage, maxDim: Int = 2600) -> CGImage {
    let w = cgImage.width
    let h = cgImage.height
    let maxSide = max(w, h)
    if maxSide <= maxDim { return cgImage }
    let scale = Double(maxDim) / Double(maxSide)
    let nw = max(1, Int(Double(w) * scale))
    let nh = max(1, Int(Double(h) * scale))
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: nw,
        height: nh,
        bitsPerComponent: 8,
        bytesPerRow: nw * 4,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return cgImage }
    ctx.interpolationQuality = .high
    ctx.draw(cgImage, in: CGRect(x: 0, y: 0, width: nw, height: nh))
    return ctx.makeImage() ?? cgImage
}

func processFile(at path: String) -> FileOCRResult {
    let url = URL(fileURLWithPath: path)
    let ext = url.pathExtension.lowercased()
    
    if ext == "pdf" {
        guard let doc = PDFDocument(url: url) else {
            return FileOCRResult(path: path, text: "", confidence: 0.0, lineCount: 0)
        }
        var pageTexts: [String] = []
        var confSum = 0.0
        var confCount = 0
        var totalLines = 0
        for i in 0..<doc.pageCount {
            guard let page = doc.page(at: i) else { continue }
            let embedded = (page.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if embedded.count > 40 {
                pageTexts.append(embedded)
                confSum += 0.99
                confCount += 1
                totalLines += embedded.components(separatedBy: .newlines).count
            } else {
                let bounds = page.bounds(for: .mediaBox)
                let scale: CGFloat = 2.0
                let w = max(1, Int(bounds.width * scale))
                let h = max(1, Int(bounds.height * scale))
                let cs = CGColorSpaceCreateDeviceRGB()
                if let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) {
                    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
                    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
                    ctx.scaleBy(x: scale, y: scale)
                    page.draw(with: .mediaBox, to: ctx)
                    if let cg = ctx.makeImage() {
                        let (txt, conf, lc) = recognizeCGImage(downscaleIfNeeded(cg))
                        if !txt.isEmpty {
                            pageTexts.append(txt)
                            confSum += conf
                            confCount += 1
                            totalLines += lc
                        }
                    }
                }
            }
        }
        let avg = confCount > 0 ? confSum / Double(confCount) : 0.0
        return FileOCRResult(path: path, text: pageTexts.joined(separator: "\n\n"), confidence: avg, lineCount: totalLines)
    } else {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
              let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
            return FileOCRResult(path: path, text: "", confidence: 0.0, lineCount: 0)
        }
        let prepared = downscaleIfNeeded(cg)
        let (txt, conf, lc) = recognizeCGImage(prepared)
        return FileOCRResult(path: path, text: txt, confidence: conf, lineCount: lc)
    }
}

let args = Array(CommandLine.arguments.dropFirst())
if args.isEmpty {
    let resp = OCRResponse(files: [], combinedText: "", averageConfidence: 0.0, error: "Usage: ocr_tool <file1> [file2 ...]")
    if let data = try? JSONEncoder().encode(resp), let s = String(data: data, encoding: .utf8) {
        print(s)
    }
    exit(1)
}

var results: [FileOCRResult] = []
var allTexts: [String] = []
var confSum = 0.0
var nonEmpty = 0

for p in args {
    let res = processFile(at: p)
    results.append(res)
    if !res.text.isEmpty {
        allTexts.append(res.text)
        confSum += res.confidence
        nonEmpty += 1
    }
}

let avgConf = nonEmpty > 0 ? confSum / Double(nonEmpty) : 0.0
let resp = OCRResponse(
    files: results,
    combinedText: allTexts.joined(separator: "\n\n---\n\n"),
    averageConfidence: (avgConf * 1000).rounded() / 1000,
    error: nil
)

let encoder = JSONEncoder()
encoder.outputFormatting = [.prettyPrinted]
if let data = try? encoder.encode(resp), let s = String(data: data, encoding: .utf8) {
    print(s)
}
