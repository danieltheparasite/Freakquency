class Recorder extends AudioWorkletProcessor {
  process(inputs) {
    const i = inputs[0]
    if (i.length) this.port.postMessage([i[0].slice(), (i[1] || i[0]).slice()])
    return true
  }
}
class Crusher extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'amount', defaultValue: 0.5, minValue: 0, maxValue: 1 }] }
  held = [0, 0]; n = 0
  process([input], [output], { amount }) {
    const a = amount[0], hold = 1 + Math.floor(a * 20), step = Math.pow(2, 1 - (12 - a * 9))
    for (let s = 0; s < output[0].length; s++) {
      const take = this.n++ % hold === 0
      for (let c = 0; c < output.length; c++) {
        if (take) this.held[c] = Math.round((input[c]?.[s] ?? 0) / step) * step
        output[c][s] = this.held[c]
      }
    }
    return true
  }
}
// Two crossfaded delay taps: changes pitch without changing speed
class Pitch extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'semitones', defaultValue: 0, minValue: -12, maxValue: 12 }] }
  buf = [new Float32Array(16384), new Float32Array(16384)]; w = 0; phase = 0
  process([input], [output], { semitones }) {
    const size = 2400, ratio = Math.pow(2, semitones[0] / 12)
    for (let s = 0; s < output[0].length; s++) {
      for (let c = 0; c < output.length; c++) this.buf[c][this.w] = input[c]?.[s] ?? 0
      this.phase = (this.phase + (1 - ratio) / size + 1) % 1
      for (let c = 0; c < output.length; c++) {
        let v = 0
        for (const p of [this.phase, (this.phase + 0.5) % 1]) {
          const r = (this.w - p * size + 16384) % 16384, i = Math.floor(r), f = r - i
          v += (this.buf[c][i] * (1 - f) + this.buf[c][(i + 1) % 16384] * f) * Math.sin(Math.PI * p) ** 2
        }
        output[c][s] = v
      }
      this.w = (this.w + 1) % 16384
    }
    return true
  }
}
registerProcessor('recorder', Recorder)
registerProcessor('crusher', Crusher)
registerProcessor('pitch', Pitch)
