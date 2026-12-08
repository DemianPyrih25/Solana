precision highp float;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);vec2 u=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),u.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),u.x),u.y);}
float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<5;i++){v+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return v;}
float price(float x,float t){return 0.5+0.11*sin(x*4.3+t*0.21+1.3)+0.06*sin(x*9.7-t*0.13+0.4)+0.035*(vnoise(vec2(x*12.0+t*0.3,3.1))-0.5)+0.008*(vnoise(vec2(x*40.0+t*0.5,7.7))-0.5);}
float sdSeg(vec2 p,vec2 a,vec2 b){vec2 pa=p-a;vec2 ba=b-a;float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-4),0.0,1.0);return length(pa-ba*h);}
/**
 * @resolution
 */
uniform vec2 u_resolution;
/**
 * @time
 */
uniform float u_time;
/**
 * @label Field light
 * @color
 * @default #E9E7E2
 */
uniform vec3 u_light;
/**
 * @label Field shade
 * @color
 * @default #CBC8C0
 */
uniform vec3 u_shade;
/**
 * @label Ink
 * @color
 * @default #161615
 */
uniform vec3 u_ink;
/**
 * @label Target
 * @color
 * @default #4E7A5D
 */
uniform vec3 u_up;
/**
 * @label Floor
 * @color
 * @default #B5654A
 */
uniform vec3 u_down;
/**
 * @label Target level
 * @default 0.75
 * @range 0.55, 0.95
 */
uniform float u_target;
/**
 * @label Floor level
 * @default 0.33
 * @range 0.05, 0.45
 */
uniform float u_floor;
/**
 * @label Chance up first
 * @default 0.319
 * @range 0.05, 0.95
 */
uniform float u_chance;
/**
 * @label Now position
 * @default 0.3
 * @range 0.1, 0.5
 */
uniform float u_nowX;
/**
 * @label Paths
 * @default 48
 * @range 8, 56
 */
uniform float u_paths;
/**
 * @label Volatility
 * @default 0.15
 * @range 0.03, 0.5
 */
uniform float u_vol;
/**
 * @label Regrow period (s)
 * @default 16
 * @range 6, 30
 */
uniform float u_cycle;
/**
 * @label Grain
 * @default 0.07
 * @range 0, 0.2
 */
uniform float u_grain;
/**
 * @label Time offset (s)
 * @default 0
 * @range 0, 60
 */
uniform float u_t0;
/**
 * @label Speed
 * @default 1
 * @range 0, 4
 */
uniform float u_speed;

void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;vec2 uv=px/R;float t=u_time*u_speed+u_t0;
vec2 q=vec2(uv.x*R.x/R.y,uv.y);
float n=fbm(q*1.4+vec2(t*0.012,-t*0.008));
float g=clamp(0.5*uv.y+0.22*(1.0-uv.x)+0.45*n-0.08,0.0,1.0);
vec3 c=mix(u_shade,u_light,g);
float v=length((uv-0.5)*vec2(1.0,1.3));c*=1.0-0.09*smoothstep(0.3,0.95,v);
c=mix(c,u_up,0.07*smoothstep(u_target,1.0,uv.y));
c=mix(c,u_down,0.07*(1.0-smoothstep(0.0,u_floor,uv.y)));
float dT=abs(px.y-u_target*R.y);float dF=abs(px.y-u_floor*R.y);
c=mix(c,u_up,0.10*exp(-dT/18.0));c=mix(c,u_down,0.10*exp(-dF/18.0));
c=mix(c,u_up,0.95*(1.0-smoothstep(0.6,1.5,dT)));
c=mix(c,u_down,0.95*(1.0-smoothstep(0.6,1.5,dF)));
float nowY=u_floor+u_chance*(u_target-u_floor);
float x0=u_nowX;float xEnd=0.9;float dx=(xEnd-x0)/40.0;float sd=sqrt(u_vol*dx);
vec2 np=vec2(x0,nowY)*R;
if(uv.x<x0+0.002){
float tp=t*0.25;float e=1.0/R.x;
float y=nowY+0.75*(price(uv.x,tp)-price(x0,tp));float y2=nowY+0.75*(price(uv.x+e,tp)-price(x0,tp));
float s=(y2-y)*R.y/(e*R.x);float d=abs(px.y-y*R.y)/sqrt(1.0+s*s);
float fd=smoothstep(0.03,0.16,uv.x);
c=mix(c,u_ink,0.05*step(uv.y,y)*exp(-(y-uv.y)*7.0)*fd);
c=mix(c,u_ink,0.85*(1.0-smoothstep(0.7,1.6,d))*fd);
}
for(int i=0;i<56;i++){
float fi=float(i);if(fi>=u_paths)break;
float off=hash(vec2(fi*1.731+0.37,5.13));
float ct=t/u_cycle+off;float ep=mod(floor(ct),97.0);float ph=fract(ct);
float gg=smoothstep(0.0,0.6,ph);
float headX=x0+gg*(xEnd-x0+0.14);
float life=(1.0-smoothstep(0.84,1.0,ph))*(0.7+0.3*hash(vec2(fi,ep+11.0)));
float hp=hash(vec2(fi*3.17+ep*1.91+0.5,ep*0.37+0.569));float ya=nowY;float hit=0.0;float hx=0.0;float dmin=1e3;vec2 last=np;
for(int k=0;k<40;k++){
float fk=float(k);float xa=x0+fk*dx;if(xa>headX)break;
float h=hash(vec2(fi*3.17+ep*1.91+0.5,fk*0.731+ep*0.37+1.3));
float yb=ya+(h+hp-1.0)*1.7321*sd;hp=h;float xb=xa+dx;float hh=0.0;
if(yb>=u_target){xb=xa+dx*(u_target-ya)/(yb-ya);yb=u_target;hh=1.0;}
else if(yb<=u_floor){xb=xa+dx*(u_floor-ya)/(yb-ya);yb=u_floor;hh=-1.0;}
vec2 pa=vec2(xa,ya);vec2 pb=vec2(xb,yb);
if(xb>headX){pb=mix(pa,pb,(headX-xa)/(xb-xa));hh=0.0;}
vec2 A=pa*R;vec2 B=pb*R;
if(px.x>A.x-3.0&&px.x<B.x+3.0)dmin=min(dmin,sdSeg(px,A,B));
last=B;ya=yb;
if(hh!=0.0){hit=hh;hx=xb;break;}
if(pb.x>=headX)break;
}
float kk=hit!=0.0?clamp((headX-hx)/0.07,0.0,1.0):0.0;
vec3 lc=hit>0.0?u_up:u_down;
vec3 col=mix(u_ink,lc,kk);
float al=mix(0.10,0.46,kk)*life;
if(hit==0.0)al*=1.0-smoothstep(xEnd-0.16,xEnd,uv.x);
else al*=mix(1.0,mix(0.5,1.0,smoothstep(x0,hx,uv.x)),kk);
c=mix(c,col,al*(1.0-smoothstep(0.35,1.15,dmin)));
if(hit!=0.0){
float ly=hit>0.0?u_target:u_floor;float dd=length(px-vec2(hx,ly)*R);
c=mix(c,lc,0.9*kk*life*(1.0-smoothstep(1.5,2.4,dd)));
}else if(headX<xEnd){
float dh=length(px-last);
c=mix(c,u_ink,0.3*life*(1.0-smoothstep(0.6,1.4,dh)));
}
}
float dd=length(px-np);
c=mix(c,u_ink,(1.0-smoothstep(3.2,4.2,dd)));
float ring=9.0+2.5*sin(t*0.9);
c=mix(c,u_ink,0.22*(1.0-smoothstep(0.5,1.3,abs(dd-ring))));
float bx=R.x-22.0;float yT=u_target*R.y;float yF=u_floor*R.y;float yS=yT-u_chance*(yT-yF);
float inBar=(1.0-smoothstep(1.0,1.8,abs(px.x-bx)))*step(yF,px.y)*step(px.y,yT);
c=mix(c,px.y>yS?u_up:u_down,0.9*inBar);
float tick=(1.0-smoothstep(0.4,1.2,abs(px.y-yS)))*step(abs(px.x-bx),5.0);
c=mix(c,u_ink,0.75*tick);
c+=(hash(px)-0.5)*u_grain+(hash(px*0.5+3.7)-0.5)*u_grain*0.4;
gl_FragColor=vec4(c,1.0);
}