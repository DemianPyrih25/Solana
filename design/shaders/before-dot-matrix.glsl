precision highp float;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);vec2 u=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),u.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),u.x),u.y);}
float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<5;i++){v+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return v;}
float price(float x,float t){return 0.5+0.11*sin(x*4.3+t*0.21+1.3)+0.06*sin(x*9.7-t*0.13+0.4)+0.07*(vnoise(vec2(x*18.0+t*0.4,3.1))-0.5)+0.024*(vnoise(vec2(x*70.0+t,7.7))-0.5);}
/**
 * @resolution
 */
uniform vec2 u_resolution;
/**
 * @time
 */
uniform float u_time;
/**
 * @label Paper
 * @color
 * @default #F1F0EC
 */
uniform vec3 u_paper;
/**
 * @label Price dots
 * @color
 * @default #161615
 */
uniform vec3 u_ink;
/**
 * @label Grid dots
 * @color
 * @default #8E8D87
 */
uniform vec3 u_mid;
/**
 * @label Target row
 * @color
 * @default #4E7A5D
 */
uniform vec3 u_up;
/**
 * @label Floor row
 * @color
 * @default #B5654A
 */
uniform vec3 u_down;
/**
 * @label Cell size
 * @default 7
 * @range 5, 20
 */
uniform float u_cell;
/**
 * @label Target level
 * @default 0.78
 * @range 0.6, 0.95
 */
uniform float u_target;
/**
 * @label Floor level
 * @default 0.22
 * @range 0.05, 0.4
 */
uniform float u_floor;
/**
 * @label Now position
 * @default 0.78
 * @range 0.5, 0.95
 */
uniform float u_now;
/**
 * @label Speed
 * @default 1
 * @range 0, 4
 */
uniform float u_speed;

void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;float t=u_time*u_speed;float s=u_cell;
vec2 cell=floor(px/s);vec2 cc=(cell+0.5)*s;float d=length(px-cc);
float x=cc.x/R.x;float tq=floor(t*1.5)/1.5;
float pa=price(x-0.5*s/R.x,tq)*R.y;float pb=price(x+0.5*s/R.x,tq)*R.y;float pc=price(x,tq)*R.y;
float lo=min(pa,pb)-0.5*s;float hi=max(pa,pb)+0.5*s;
float live=step(0.04,x)*(1.0-step(u_now,x));
float onL=step(lo,cc.y)*step(cc.y,hi)*live;
float rowT=1.0-step(0.5*s,abs(cc.y-u_target*R.y));
float rowF=1.0-step(0.5*s,abs(cc.y-u_floor*R.y));
float under=step(cc.y,pc)*live;
float ht=s*0.34*exp((cc.y-pc)/(R.y*0.16));
vec3 col=u_mid;float r=0.75;float a=0.45;
if(under>0.5&&ht>r){r=ht;col=u_ink;a=0.32;}
if(rowT>0.5){r=s*0.24;col=u_up;a=0.95;}
if(rowF>0.5){r=s*0.24;col=u_down;a=0.95;}
if(onL>0.5){r=s*0.38;col=u_ink;a=1.0;}
vec2 nc=(floor(vec2(u_now*R.x,price(u_now-s/R.x*0.5,tq)*R.y)/s)+0.5)*s;
float isNow=1.0-step(0.5,length(cc-nc));
float ringA=0.85*(1.0-smoothstep(0.35,1.1,abs(length(px-nc)-s*1.35)));
vec3 c=u_paper*(0.985+0.03*fbm(px/R.y*3.0));
c=mix(c,col,a*(1.0-smoothstep(r-0.6,r+0.6,d)));
c=mix(c,u_ink,ringA);
c+=(hash(px)-0.5)*0.035;
gl_FragColor=vec4(c,1.0);
}