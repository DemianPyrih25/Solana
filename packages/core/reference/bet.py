import math
TAKER=0.00035; BUILDER=0.0005; F=TAKER+BUILDER
DELTA=0.01; EPS=0.003; S_TP=0.0002; S_SL=0.0005
PHI_FLOOR=0.001; SL_BAND=0.05; TP_BAND=0.005

def hit_dist(P0,U,L,sig):
    a=math.log(U/P0); b=math.log(P0/L); w=a+b
    def S(t): return sum(4/(n*math.pi)*math.sin(n*math.pi*b/w)
                         *math.exp(-(n*math.pi)**2*sig**2*t/(2*w*w)) for n in range(1,400,2))
    def q(p):
        lo,hi=0.0,a*b/sig**2*50
        for _ in range(100):
            mid=(lo+hi)/2; lo,hi=(mid,hi) if 1-S(mid)<p else (lo,mid)
        return lo
    return dict(mean=a*b/sig**2, eup=(w*w-b*b)/(3*sig**2), edn=b*(2*w-b)/(3*sig**2),
                med=q(0.5), q90=q(0.9), p1d=1-S(1.0), p7d=1-S(7.0))

def bet(P0,U,L,C,direction='up',lot=0.01,tick=0.01,m=0.02,Lmax=25,sig=0.046,phi=0.0003,phi7max=0.00083):
    P=(P0-L)/(U-L) if direction=='up' else (U-P0)/(U-L)
    h=hit_dist(P0,U,L,sig); H=h['q90']; phis=max(abs(phi),abs(phi7max),PHI_FLOOR)
    if direction=='up':
        Pin=P0*(1+EPS); Ls=L*(1-DELTA); D=(1-Ls/Pin)+(m+F)*Ls/Pin+F+phis*H
    else:
        Pin=P0*(1-EPS); Us=U*(1+DELTA); D=(Us/Pin-1)+(m+F)*Us/Pin+F+phis*H
    N=min(C/D, C*Lmax/(1+F*Lmax))
    lots=math.floor(N/(Pin*lot)+1e-9); q=lots*lot; Nw=q*Pin
    if direction=='up':
        liq0=(q*Pin-(C-F*Nw))/(q*(1-m)); liqH=(q*Pin-(C-F*Nw-phis*Nw*H))/(q*(1-m))
        bk=(q*Pin-(C-F*Nw-phis*Nw*H))/(q*(1-F))
        sl=max(math.floor(L*(1-SL_BAND)/tick), math.ceil(bk*1.001/tick))*tick; ok=liqH<=Ls
    else:
        liq0=(q*Pin+C-F*Nw)/(q*(1+m)); liqH=(q*Pin+C-F*Nw-phis*Nw*H)/(q*(1+m))
        bk=(q*Pin+C-F*Nw-phis*Nw*H)/(q*(1+F))
        sl=min(math.ceil(U*(1+SL_BAND)/tick), math.floor(bk*0.999/tick))*tick; ok=liqH>=Us
    Pf=P0; N0=q*Pf
    if direction=='up':
        xu=U*(1-S_TP); xl=L*(1-S_SL)
        W=q*(xu-Pf)-F*N0-F*q*xu-phi*N0*h['eup']
        Lo=min(C,q*(Pf-xl)+F*N0+F*q*xl+phi*N0*h['edn'])
        rev=BUILDER*(N0+P*q*xu+(1-P)*q*xl)
    else:
        xl=L*(1+S_TP); xu=U*(1+S_SL)
        W=q*(Pf-xl)-F*N0-F*q*xl+phi*N0*h['edn']
        Lo=min(C,q*(xu-Pf)+F*N0+F*q*xu-phi*N0*h['eup'])
        rev=BUILDER*(N0+P*q*xl+(1-P)*q*xu)
    return dict(P=P,lots=lots,N=N0,lev=N0/C,liq0=liq0,liqH=liqH,bk=bk,sl_exec=sl,ok=ok,
                R_win=C+W,R_lose=C-Lo,pi=Lo/(W+Lo),cost=-(P*W-(1-P)*Lo),rev=rev,**h)
