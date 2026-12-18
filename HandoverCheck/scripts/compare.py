"""Local paired-view triage. This model has only synthetic training data."""
import json,sys,math,random
from PIL import Image,ImageOps

def features(points):
    xs,ys=zip(*points)
    w,h=max(xs)-min(xs)+1,max(ys)-min(ys)+1
    return (min(w,h)/max(w,h),len(points)/(w*h),min(1,len(points)/max(w,h)/10))

def examples():
    rng=random.Random(42)
    for _ in range(40):
        length=rng.randint(30,145)
        rise=rng.uniform(-.45,.45)
        width=rng.randint(1,5)
        yield features([(i,int(i*rise)+j) for i in range(length) for j in range(width)]),1
        yield features([(i,j) for i in range(24) for j in range(rng.randint(12,30))]),0
        yield features([(rng.randrange(120),rng.randrange(80)) for i in range(90)]),0

def compare(paths):
    frames=[]
    for path in paths:
        with Image.open(path) as im:
            if im.format not in ('JPEG','PNG') or im.width*im.height>24000000 or min(im.size)<200:
                return 'Review manually. Use clear, comparable images.'
            frame=ImageOps.exif_transpose(im).convert('L')
            frame.thumbnail((960,960))
            frames.append(frame)
    a,b=frames
    if a.size!=b.size or any(im.getextrema()[1]-im.getextrema()[0]<32 for im in frames):
        return 'Review manually. Check framing and contrast.'
    delta=[y-x for x,y in zip(a.tobytes(),b.tobytes())]
    offset=sum(delta)/len(delta)
    hits=[(i%a.width,i//a.width) for i,d in enumerate(delta) if abs(d-offset)>40]
    if len(hits)>len(delta)*.05 or abs(offset)>40:
        return 'Retake or review. Lighting or viewpoint may have changed.'
    if len(hits)<15:
        return 'No clear change detected. Check both images manually.'
    vector=features(hits)
    neighbors=sorted((math.dist(vector,v),label) for v,label in examples())[:5]
    label='Possible new scratch' if sum(y for _,y in neighbors)>=4 and neighbors[0][0]<.35 else 'Unclassified change'
    x,y=zip(*hits)
    region=('upper','middle','lower')[int(sum(y)/len(y)*3/a.height)]+' '+('left','center','right')[int(sum(x)/len(x)*3/a.width)]
    return f'{label} near {region}. Changed pixels cover {100*len(hits)/len(delta):.2f}% of the frame. Review required.'

if __name__=='__main__':
    try: print(compare(sys.argv[1:]))
    except Exception: print('Image decoding failed. Review manually.')
