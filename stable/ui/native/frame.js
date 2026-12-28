import {corners, outline} from '../web/scene.js'

// Consume the canonical list result before the next render may reuse its storage.
export function sample(scene, width, height, tick) {
  if (![width,height].every(x => Number.isInteger(x) && x >= 1 && x <= 16384))
    throw new RangeError('Viewport outside frame limits')
  const result = scene.render(width,height,tick) >>> 0
  const view = new DataView(scene.memory.buffer)
  if (result % 4 || result + 8 > view.byteLength) throw new RangeError('Invalid frame result')
  const base = view.getUint32(result,true)
  const count = view.getUint32(result+4,true)
  if (base % 4 || count > 3276 || base + 20*count > view.byteLength)
    throw new RangeError('Invalid rectangle list')
  const items = []
  for (let i=0; i<count; i++) {
    const p = base + 20*i
    const x = view.getInt32(p,true), y = view.getInt32(p+4,true)
    const w = view.getUint32(p+8,true), h = view.getUint32(p+12,true)
    const rgba = view.getUint32(p+16,true)
    const left = Math.max(x,0), top = Math.max(y,0)
    const right = Math.min(width,x+w), bottom = Math.min(height,y+h)
    if (left < right && top < bottom && rgba >>> 24)
      items.push({index:i,left,top,right,bottom,rgba})
  }
  return items
}

export function inspect(items,x,y) {
  return items.findLast(r => x >= r.left && x < r.right && y >= r.top && y < r.bottom)
}

export function paintScene(cr,items,selection,guides = false) {
  cr.pushGroup()
  for (const r of items) {
    const c = r.rgba
    cr.setSourceRGBA((c&255)/255, ((c>>>8)&255)/255, ((c>>>16)&255)/255, (c>>>24)/255)
    cr.rectangle(r.left,r.top,r.right-r.left,r.bottom-r.top)
    cr.fill()
  }
  cr.popGroupToSource()
  cr.paint()
  const item = outline(items, selection)
  if (item) {
    for (const [color,size] of [[0.08,4],[1,2]]) {
      cr.setSourceRGB(color,color,color)
      cr.setLineWidth(size)
      cr.rectangle(item.left+1,item.top+1,Math.max(1,item.right-item.left-2),Math.max(1,item.bottom-item.top-2))
      cr.stroke()
    }
    if (guides) corners(item, (x, y, size, light) => {
      const shade = light ? 1 : .08
      cr.setSourceRGB(shade,shade,shade)
      cr.rectangle(x,y,size,size)
      cr.fill()
    })
  }
  return item
}
