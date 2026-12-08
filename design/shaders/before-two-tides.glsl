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
 * @label Ground
 * @color
 * @default #E4E2DC
 */
uniform vec3 u_bg;
/**
 * @label Target tide
 * @color
 * @default #4E7A5D
 */
uniform vec3 u_up;
/**
 * @label Floor tide
 * @color
 * @default #B5654A
 */
uniform vec3 u_down;
/**
 * @label Shadow
 * @color
 * @default #161615
 */
uniform vec3 u_ink;
/**
 * @label Tide size
 * @default 0.42
 * @range 0.2, 0.8
 */
uniform float u_size;
/**
 * @label Grain
 * @default 0.32
 * @range 0, 0.6
 */
uniform float u_grain;
/**
 * @label Speed
 * @default 1
 * @range 0, 4
 */
uniform float u_speed;

void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;vec2 uv=px/R;float t=u_time*u_speed;float asp=R.x/R.y;
vec2 p=vec2((uv.x-0.5)*asp,uv.y-0.5);
p+=0.16*vec2(fbm(p*2.2+vec2(t*0.03,0.0))-0.5,fbm(p*2.2+vec2(3.0,7.0)-t*0.03)-0.5);
vec2 c1=vec2(-0.22*min(asp,1.4)+0.07*sin(t*0.13),0.24+0.04*cos(t*0.17));
vec2 c2=vec2(0.2*min(asp,1.4)+0.07*cos(t*0.11),-0.25+0.04*sin(t*0.19));
float r=u_size;
float b1=exp(-dot(p-c1,p-c1)/(r*r));float b2=exp(-dot(p-c2,p-c2)/(r*r*0.92));
float g=hash(px)-0.5;float g2=hash(px+17.3)-0.5;
float m1=clamp(b1*1.1+g*u_grain*b1,0.0,1.0);float m2=clamp(b2*1.1+g2*u_grain*b2,0.0,1.0);
vec3 c=u_bg;
c=mix(c,mix(u_up,u_bg,0.12),0.88*m1);
c=mix(c,mix(u_down,u_bg,0.1),0.85*m2);
c=mix(c,u_ink,0.12*(1.0-smoothstep(0.0,0.5,abs(p.y+0.01)))*m1*m2*4.0);
float v=length((uv-0.5)*vec2(1.0,1.1));c*=1.0-0.12*smoothstep(0.35,1.0,v);
c+=(hash(px*1.7+5.1)-0.5)*0.07;
gl_FragColor=vec4(c,1.0);
}