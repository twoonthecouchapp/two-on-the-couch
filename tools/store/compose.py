from PIL import Image,ImageDraw,ImageFont,ImageFilter
import os
I='/usr/share/fonts/opentype/inter/'
SET=[('yes',"Pick together","Both say yes and it's a match","Samen kiezen","Allebei ja? Dan is het een match"),
('keep',"Keep watching","Your next episode, one tap away","Verder kijken","Je volgende aflevering, één tik weg"),
('hero',"Tonight's pick","A show that suits you both","Keuze voor vanavond","Een serie die bij jullie allebei past"),
('prev',"Previously on…","A recap of where you left off","Wat gebeurde er ook alweer?","Een korte terugblik op waar je was"),
('soon',"Never miss a new season","See what's coming up, and when","Mis geen nieuw seizoen","Zie wat eraan komt, en wanneer"),
('fold2',"How well do you match?","See where your tastes meet","Hoe goed passen jullie?","Zie waar jullie smaken samenkomen"),
('fold1',"Your year in shows","Hours, episodes and favourites","Jullie jaar in series","Uren, afleveringen en favorieten")]
W,H=1080,1920;PW=900;PH=1550;X=90;Y=300;R=56
def fit(d,t,f,size,mx):
    while d.textlength(t,ImageFont.truetype(f,size))>mx: size-=2
    return ImageFont.truetype(f,size)
for l in('en','nl'):
    out=f'/tmp/store/out/{l}';os.makedirs(out,exist_ok=True)
    for k,(n,te,se,tn,sn) in enumerate(SET,1):
        t,s=(te,se) if l=='en' else (tn,sn)
        im=Image.new('RGB',(W,H));d=ImageDraw.Draw(im);a,b=(247,177,102),(232,117,60)
        for y in range(H): d.line([(0,y),(W,y)],fill=tuple(round(p+(q-p)*y/H) for p,q in zip(a,b)))
        sh=Image.new('L',(W,H),0);ImageDraw.Draw(sh).rounded_rectangle([X,Y+16,X+PW,Y+PH+16],R,fill=95);im.paste((90,40,10),(0,0),sh.filter(ImageFilter.GaussianBlur(26)))
        ph=Image.open(f'raw/{l}_{n}.png').convert('RGB').resize((PW,PH),Image.LANCZOS)
        m=Image.new('L',(PW*2,PH*2),0);ImageDraw.Draw(m).rounded_rectangle([0,0,PW*2-1,PH*2-1],R*2,fill=255);im.paste(ph,(X,Y),m.resize((PW,PH),Image.LANCZOS))
        d=ImageDraw.Draw(im);d.text((W/2,150),t,font=fit(d,t,I+'InterDisplay-Bold.otf',82,960),fill=(17,17,22),anchor='ms');d.text((W/2,226),s,font=fit(d,s,I+'Inter-Medium.otf',44,960),fill=(17,17,22),anchor='ms')
        im.save(f'{out}/{k} {te.lower().replace("…","").replace("?","").replace(chr(39),"")} {l}.png')
    import glob
    fs=sorted(glob.glob(out+'/*.png'));s=Image.new('RGB',(7*330,570),'white')
    for i,f in enumerate(fs): s.paste(Image.open(f).resize((316,562),Image.LANCZOS),(i*330,4))
    s.save(f'/tmp/store/sheet_{l}.png')
