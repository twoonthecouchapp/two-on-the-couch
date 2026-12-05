import sys,glob,os
from PIL import Image
src,dst=sys.argv[1],sys.argv[2];os.makedirs(dst,exist_ok=True)
for f in sorted(glob.glob(src+'/*.png')):
    im=Image.open(f).convert('RGB');w,h=im.size;H=880
    segs=[im.crop((0,y,w,min(h,y+H))) for y in range(0,h,H)]
    for k in range(0,len(segs),4):
        part=segs[k:k+4];out=Image.new('RGB',(len(part)*(w+12),H),(255,0,255))
        for i,s in enumerate(part):out.paste(s,(i*(w+12),0))
        out.save(f"{dst}/{os.path.basename(f)[:-4]}_{k//4}.png")
